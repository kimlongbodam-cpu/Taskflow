//! End-to-end API tests running inside the Workers runtime (Miniflare) with a
//! local D1 database and R2 bucket. Every test creates its own team and users.

import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { hashPassword } from "../src/auth";
import { runReminders } from "../src/notify";
import { parseMentions, sanitizeFileName } from "../src/routes/task-extras";

/** The Worker under test (its default export). */
const SELF = (exports as unknown as { default: Fetcher }).default;
const PASSWORD = "Secret-pass-1";

interface User {
  id: string;
  email: string;
  token: string;
}

interface Res {
  status: number;
  body: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  headers: Headers;
}

async function call(
  method: string,
  path: string,
  opts: { user?: User; org?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<Res> {
  const headers: Record<string, string> = { ...opts.headers };
  if (opts.user) headers.authorization = `Bearer ${opts.user.token}`;
  if (opts.org) headers["x-organization-id"] = opts.org;
  let body: BodyInit | undefined;
  if (opts.body instanceof FormData) body = opts.body;
  else if (opts.body !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  const res = await SELF.fetch(`http://example.com/api/v1${path}`, { method, headers, body });
  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed, headers: res.headers };
}

async function makeOrg(): Promise<string> {
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO organizations (id, name, slug) VALUES (?, 'Test team', ?)")
    .bind(id, `t-${id}`)
    .run();
  return id;
}

const passwordHash = hashPassword(PASSWORD);

async function makeUser(org: string, name: string, role: string): Promise<User> {
  const id = crypto.randomUUID();
  const email = `${id}@test.local`;
  await env.DB.batch([
    env.DB.prepare("INSERT INTO users (id, email, name, password_hash) VALUES (?, ?, ?, ?)").bind(
      id,
      email,
      name,
      await passwordHash,
    ),
    env.DB.prepare("INSERT INTO organization_members (organization_id, user_id, role) VALUES (?, ?, ?)").bind(
      org,
      id,
      role,
    ),
  ]);
  const res = await call("POST", "/auth/login", { body: { email, password: PASSWORD } });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return { id, email, token: res.body.data.accessToken };
}

async function notificationTypes(user: User, org: string): Promise<string[]> {
  const res = await call("GET", "/notifications?limit=100", { user, org });
  expect(res.status).toBe(200);
  return res.body.data.items.map((n: { type: string }) => n.type);
}

describe("auth", () => {
  it("rotates refresh tokens and detects reuse", async () => {
    const org = await makeOrg();
    const user = await makeUser(org, "Alice", "ADMIN");

    let res = await call("POST", "/auth/login", { body: { email: user.email, password: "wrong-password" } });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("INVALID_CREDENTIALS");
    expect(typeof res.body.meta.requestId).toBe("string");
    expect(res.headers.get("x-request-id")).toBe(res.body.meta.requestId);

    res = await call("POST", "/auth/login", { body: { email: user.email.toUpperCase(), password: PASSWORD } });
    expect(res.status).toBe(200);
    const first = res.body.data.refreshToken;

    res = await call("POST", "/auth/refresh", { body: { refreshToken: first } });
    expect(res.status).toBe(200);
    const second = res.body.data.refreshToken;
    expect(second).not.toBe(first);

    // Replaying the consumed token is treated as theft: it fails and kills the newer session too.
    res = await call("POST", "/auth/refresh", { body: { refreshToken: first } });
    expect(res.status).toBe(401);
    res = await call("POST", "/auth/refresh", { body: { refreshToken: second } });
    expect(res.status).toBe(401);

    res = await call("GET", "/me", { user });
    expect(res.status).toBe(200);
    expect(res.body.data.memberships[0].organization.id).toBe(org);
  });

  it("rate-limits failed logins", async () => {
    const org = await makeOrg();
    const user = await makeUser(org, "Bob", "MEMBER");
    let last = 0;
    for (let i = 0; i < 11; i++) {
      last = (await call("POST", "/auth/login", { body: { email: user.email, password: "nope" } })).status;
    }
    expect(last).toBe(429);
  });

  it("rejects missing or bad tokens", async () => {
    expect((await call("GET", "/me")).status).toBe(401);
    const res = await call("GET", "/me", { headers: { authorization: "Bearer nope" } });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });
});

describe("teams", () => {
  it("cannot see each other", async () => {
    const orgA = await makeOrg();
    const orgB = await makeOrg();
    const alice = await makeUser(orgA, "Alice", "ADMIN");
    const bob = await makeUser(orgB, "Bob", "ADMIN");

    let res = await call("POST", "/tasks", { user: alice, org: orgA, body: { title: "Secret" } });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const taskId = res.body.data.id;

    expect((await call("GET", `/tasks/${taskId}`, { user: bob, org: orgB })).status).toBe(404);

    res = await call("GET", "/tasks", { user: bob, org: orgA });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("ORGANIZATION_ACCESS_DENIED");

    expect((await call("GET", "/tasks", { org: orgA })).status).toBe(401);

    // Assigning someone from another team is refused.
    res = await call("POST", "/tasks", { user: alice, org: orgA, body: { title: "X", assigneeIds: [bob.id] } });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_ASSIGNEE");
  });
});

describe("tasks", () => {
  it("lifecycle with checklist, locking, notifications and mentions", async () => {
    const org = await makeOrg();
    const lead = await makeUser(org, "Lan Anh", "MANAGER");
    const dev = await makeUser(org, "Minh", "MEMBER");

    let res = await call("POST", "/projects", { user: lead, org, body: { name: "Website" } });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const project = res.body.data.id;

    res = await call("POST", "/tasks", {
      user: lead,
      org,
      body: {
        title: "Trang chủ",
        priority: "P1",
        projectId: project,
        assigneeIds: [dev.id],
        dueAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
      },
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const id = res.body.data.id;
    expect(res.body.data.number).toBe(1);
    expect(res.body.data.project.name).toBe("Website");
    expect(await notificationTypes(dev, org)).toContain("task.assigned");

    // Checklist drives progress.
    const a = await call("POST", `/tasks/${id}/checklist`, { user: dev, org, body: { title: "Bố cục" } });
    expect(a.status).toBe(200);
    await call("POST", `/tasks/${id}/checklist`, { user: dev, org, body: { title: "Màu sắc" } });
    res = await call("PATCH", `/tasks/${id}/checklist/${a.body.data.id}`, { user: dev, org, body: { isDone: true } });
    expect(res.status).toBe(200);
    expect(res.body.data.isDone).toBe(true);

    res = await call("GET", `/tasks/${id}`, { user: dev, org });
    expect(res.body.data.progress).toBe(50);
    expect(res.body.data.checklistDone).toBe(1);
    expect(res.body.data.checklistTotal).toBe(2);
    const version = res.body.data.version;

    // Optimistic locking.
    res = await call("PATCH", `/tasks/${id}`, { user: dev, org, body: { version, status: "DOING" } });
    expect(res.status).toBe(200);
    res = await call("PATCH", `/tasks/${id}`, { user: dev, org, body: { version, title: "stale" } });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("TASK_VERSION_CONFLICT");

    // Finishing notifies the creator and forces 100%.
    res = await call("PATCH", `/tasks/${id}`, { user: dev, org, body: { version: version + 1, status: "DONE" } });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data.progress).toBe(100);
    expect(typeof res.body.data.completedAt).toBe("string");
    expect(await notificationTypes(lead, org)).toContain("task.done");
    const doneVersion = res.body.data.version;

    // Project stats follow the task.
    res = await call("GET", `/projects/${project}`, { user: dev, org });
    expect(res.body.data.taskStats).toEqual({ total: 1, done: 1, open: 0, overdue: 0 });
    expect(res.body.data.progress).toBe(100);

    // Clearing nullable fields with explicit null.
    res = await call("PATCH", `/tasks/${id}`, {
      user: dev,
      org,
      body: { version: doneVersion, dueAt: null, projectId: null },
    });
    expect(res.status).toBe(200);
    expect(res.body.data.dueAt).toBeNull();
    expect(res.body.data.project).toBeNull();

    // Mentions.
    res = await call("POST", `/tasks/${id}/comments`, { user: dev, org, body: { body: "Nhờ @lan anh xem giúp" } });
    expect(res.status).toBe(200);
    expect(res.body.data.mentionedUserIds).toEqual([lead.id]);
    expect(await notificationTypes(lead, org)).toContain("task.mentioned");
    res = await call("GET", `/tasks?search=TRANG`, { user: dev, org });
    expect(res.body.data.items[0].commentCount).toBe(1);
    expect(res.body.data.items[0].mentionedUserIds).toEqual([lead.id]);
    expect(res.body.data.items[0].lastComment.authorName).toBe("Minh");

    // Labels.
    res = await call("POST", "/tasks/meta/labels", { user: dev, org, body: { name: "Gấp", color: "#ef4444" } });
    expect(res.status).toBe(200);
    const label = res.body.data.id;
    expect((await call("POST", "/tasks/meta/labels", { user: dev, org, body: { name: "Gấp" } })).body.error.code).toBe(
      "LABEL_EXISTS",
    );
    res = await call("POST", `/tasks/${id}/labels`, { user: dev, org, body: { labelIds: [label] } });
    expect(res.body.data).toEqual([{ id: label, name: "Gấp", color: "#ef4444" }]);

    // Members may not delete someone else's task; the creator may.
    expect((await call("DELETE", `/tasks/${id}`, { user: dev, org })).status).toBe(403);
    expect((await call("DELETE", `/tasks/${id}`, { user: lead, org })).status).toBe(200);
    expect((await call("GET", `/tasks/${id}`, { user: lead, org })).status).toBe(404);
  });

  it("filters my tasks, searches without case and validates input", async () => {
    const org = await makeOrg();
    const a = await makeUser(org, "A", "ADMIN");
    const b = await makeUser(org, "B", "MEMBER");
    await call("POST", "/tasks", { user: a, org, body: { title: "Cho B", assigneeIds: [b.id] } });
    await call("POST", "/tasks", { user: a, org, body: { title: "Đánh giá cho A", assigneeIds: [a.id] } });

    let res = await call("GET", "/tasks?mine=true", { user: b, org });
    expect(res.body.data.items.map((t: { title: string }) => t.title)).toEqual(["Cho B"]);

    // Unicode-aware, case-insensitive search.
    res = await call("GET", `/tasks?search=${encodeURIComponent("ĐÁNH GIÁ")}`, { user: b, org });
    expect(res.body.data.items.map((t: { title: string }) => t.title)).toEqual(["Đánh giá cho A"]);
    res = await call("GET", `/tasks?search=${encodeURIComponent("100%")}`, { user: b, org });
    expect(res.body.data.items).toEqual([]);

    res = await call("POST", "/tasks", { user: a, org, body: { title: "   " } });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect((await call("POST", "/tasks", { user: a, org, body: { title: "x", priority: "P9" } })).status).toBe(400);
    expect((await call("POST", "/tasks", { user: a, org, body: { title: 5 } })).status).toBe(400);
    expect((await call("POST", "/tasks", { user: a, org, body: { title: "x", dueAt: "tomorrow" } })).status).toBe(400);
    expect((await call("GET", "/tasks/not-a-uuid", { user: a, org })).status).toBe(400);
    expect((await call("GET", "/tasks?status=WAT", { user: a, org })).status).toBe(400);
    expect((await call("GET", "/nope", { user: a, org })).body.error.code).toBe("RESOURCE_NOT_FOUND");

    // Task numbers are per team and sequential.
    res = await call("GET", "/tasks", { user: a, org });
    expect(res.body.data.items.map((t: { number: number }) => t.number).sort()).toEqual([1, 2]);
  });
});

describe("members", () => {
  it("enforces roles and protects the last admin", async () => {
    const org = await makeOrg();
    const otherOrg = await makeOrg();
    const admin = await makeUser(org, "Admin", "ADMIN");
    const member = await makeUser(org, "Member", "MEMBER");
    const outsider = await makeUser(otherOrg, "Tên gốc", "MEMBER");

    expect((await call("POST", "/projects", { user: member, org, body: { name: "Nope" } })).status).toBe(403);
    expect((await call("POST", "/members", { user: member, org, body: { email: "x@y.z", name: "X" } })).status).toBe(403);

    // Inviting an existing account must not rename it.
    let res = await call("POST", "/members", { user: admin, org, body: { email: outsider.email, name: "Tên bị đổi" } });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data.name).toBe("Tên gốc");
    expect(res.body.data.temporaryPassword).toBeUndefined();
    res = await call("POST", "/members", { user: admin, org, body: { email: outsider.email, name: "Lần nữa" } });
    expect(res.body.error.code).toBe("MEMBER_EXISTS");

    // A brand-new account gets a temporary password that works.
    const email = `${crypto.randomUUID()}@new.local`;
    res = await call("POST", "/members", { user: admin, org, body: { email, name: "Mới" } });
    const temp = res.body.data.temporaryPassword;
    expect(temp).toMatch(/^Tf-[A-Za-z0-9]{12}$/);
    expect((await call("POST", "/auth/login", { body: { email, password: temp } })).status).toBe(200);

    // The last admin cannot be demoted or suspended.
    res = await call("PATCH", `/members/${admin.id}`, { user: admin, org, body: { role: "MEMBER" } });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("LAST_ADMIN");
    res = await call("PATCH", `/members/${admin.id}`, { user: admin, org, body: { status: "SUSPENDED" } });
    expect(res.body.error.code).toBe("LAST_ADMIN");

    // With a second admin, the first may step down.
    res = await call("PATCH", `/members/${outsider.id}`, { user: admin, org, body: { role: "ADMIN" } });
    expect(res.body.data.role).toBe("ADMIN");
    res = await call("PATCH", `/members/${admin.id}`, { user: admin, org, body: { role: "MANAGER" } });
    expect(res.status).toBe(200);
    expect(res.body.data.role).toBe("MANAGER");

    // A suspended member is locked out of the team.
    const admin2 = { ...outsider };
    expect((await call("PATCH", `/members/${member.id}`, { user: admin2, org, body: { status: "SUSPENDED" } })).status).toBe(
      200,
    );
    expect((await call("GET", "/tasks", { user: member, org })).status).toBe(403);
  });

  it("validates the team time zone", async () => {
    const org = await makeOrg();
    const admin = await makeUser(org, "Admin", "ADMIN");
    let res = await call("PATCH", "/organization", { user: admin, org, body: { timezone: "Mars/Olympus" } });
    expect(res.status).toBe(400);
    res = await call("PATCH", "/organization", { user: admin, org, body: { timezone: "Asia/Tokyo", name: "Team mới" } });
    expect(res.body.data).toMatchObject({ timezone: "Asia/Tokyo", name: "Team mới", role: "ADMIN" });
  });
});

describe("reminders", () => {
  it("are created once per deadline / per day", async () => {
    const org = await makeOrg();
    const user = await makeUser(org, "U", "ADMIN");
    const iso = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
    for (const [title, due] of [
      ["soon", iso(2)],
      ["late", iso(-3)],
      ["far", iso(24 * 5)],
    ]) {
      await call("POST", "/tasks", { user, org, body: { title, dueAt: due, assigneeIds: [user.id] } });
    }
    const res = await call("POST", "/tasks", {
      user,
      org,
      body: { title: "done", dueAt: iso(-3), assigneeIds: [user.id], status: "DONE" },
    });
    expect(res.body.data.status).toBe("DONE");

    await runReminders(env.DB);
    await runReminders(env.DB);
    const types = await notificationTypes(user, org);
    expect(types.filter((t) => t === "task.due_soon")).toHaveLength(1);
    expect(types.filter((t) => t === "task.overdue")).toHaveLength(1);

    const list = await call("GET", "/notifications", { user, org });
    const overdue = list.body.data.items.find((n: { type: string }) => n.type === "task.overdue");
    expect(overdue.body).toMatch(/^Task #2 đã quá hạn từ \d{2}:\d{2} \d{2}\/\d{2}$/);
    expect(overdue.payload.taskId).toBeTruthy();

    const all = await call("POST", "/notifications/read-all", { user, org });
    expect(all.body.data.updated).toBe(2);
    expect((await call("GET", "/notifications", { user, org })).body.data.unreadCount).toBe(0);
  });
});

describe("attachments", () => {
  it("round-trip through R2 and are never served as HTML", async () => {
    const org = await makeOrg();
    const user = await makeUser(org, "U", "ADMIN");
    const task = await call("POST", "/tasks", { user, org, body: { title: "files" } });
    const id = task.body.data.id;

    const form = new FormData();
    form.append("file", new File(["<h1>hi</h1>"], "../../evil<script>.html", { type: "text/html" }));
    let res = await call("POST", `/tasks/${id}/attachments`, { user, org, body: form });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data.fileName).toBe("evil_script_.html");
    const att = res.body.data.id;

    res = await call("GET", `/tasks/attachments/${att}/download`, { user, org });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/octet-stream");
    expect(res.headers.get("content-disposition")).toMatch(/^attachment/);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.body).toBe("<h1>hi</h1>");

    // Another team cannot download it.
    const otherOrg = await makeOrg();
    const other = await makeUser(otherOrg, "O", "ADMIN");
    expect((await call("GET", `/tasks/attachments/${att}/download`, { user: other, org: otherOrg })).status).toBe(404);

    res = await call("GET", `/tasks/${id}`, { user, org });
    expect(res.body.data.attachmentCount).toBe(1);
    expect(res.body.data.attachments[0].downloadUrl).toBe(`/api/v1/tasks/attachments/${att}/download`);

    expect((await call("DELETE", `/tasks/${id}/attachments/${att}`, { user, org })).status).toBe(200);
    expect(await env.FILES!.get(`${org}/${id}/${att}`)).toBeNull();
  });
});

describe("helpers", () => {
  it("parses mentions, longest name first", () => {
    const a = crypto.randomUUID();
    const b = crypto.randomUUID();
    const members = [
      { id: a, name: "Lan" },
      { id: b, name: "Lan Anh" },
    ];
    expect(parseMentions("chào @lan anh!", members)).toEqual([b]);
    expect(parseMentions("@Lan, @Lan Anh", members)).toEqual([b, a]);
    expect(parseMentions("email lan@x.com @Lanh", members)).toEqual([]);
    expect(parseMentions(`@${a}`, members)).toEqual([a]);
  });

  it("sanitizes file names", () => {
    expect(sanitizeFileName("../../etc/passwd")).toBe("passwd");
    expect(sanitizeFileName("Báo cáo (1).pdf")).toBe("Báo cáo (1).pdf");
    expect(sanitizeFileName("..")).toBe("file");
    expect(sanitizeFileName("a\\b\\c.txt")).toBe("c.txt");
  });

  it("allows CORS only for the configured frontend origin", async () => {
    let res = await SELF.fetch("http://example.com/api/v1/health", {
      method: "OPTIONS",
      headers: { origin: "http://localhost:3000", "access-control-request-method": "GET" },
    });
    expect(res.headers.get("access-control-allow-origin")).toBe("http://localhost:3000");
    res = await SELF.fetch("http://example.com/api/v1/health", { headers: { origin: "https://evil.example" } });
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });
});
