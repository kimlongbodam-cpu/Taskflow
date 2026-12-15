//! Tests for team API keys and the bulk import endpoint.

import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { call, makeOrg, makeUser, notificationTypes, type User } from "./helpers";

async function createKey(admin: User, org: string, name = "Sync script"): Promise<{ id: string; key: string }> {
  const res = await call("POST", "/api-keys", { user: admin, org, body: { name } });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.data;
}

/** Calls the API authenticated with an API key instead of a login token. */
function withKey(method: string, path: string, key: string, body?: unknown, headers: Record<string, string> = {}) {
  return call(method, path, { body, headers: { "x-api-key": key, ...headers } });
}

describe("api keys", () => {
  it("are managed by admins and shown only once", async () => {
    const org = await makeOrg();
    const admin = await makeUser(org, "Admin", "ADMIN");
    const lead = await makeUser(org, "Lead", "MANAGER");

    expect((await call("POST", "/api-keys", { user: lead, org, body: { name: "x" } })).status).toBe(403);
    expect((await call("GET", "/api-keys", { user: lead, org })).status).toBe(403);

    const created = await createKey(admin, org);
    expect(created.key).toMatch(/^tfk_[A-Za-z0-9]{40}$/);

    const list = await call("GET", "/api-keys", { user: admin, org });
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0]).toMatchObject({ id: created.id, name: "Sync script", revokedAt: null });
    expect(list.body.data[0].prefix).toBe(created.key.slice(0, 10));
    expect(JSON.stringify(list.body)).not.toContain(created.key);

    // Works without X-Organization-Id; the key decides the team.
    const tasks = await withKey("GET", "/tasks", created.key);
    expect(tasks.status, JSON.stringify(tasks.body)).toBe(200);

    // A header for another team is refused.
    const other = await makeOrg();
    const wrong = await withKey("GET", "/tasks", created.key, undefined, { "x-organization-id": other });
    expect(wrong.status).toBe(403);

    // Header with the key's own team is fine; Bearer form works too.
    expect((await withKey("GET", "/tasks", created.key, undefined, { "x-organization-id": org })).status).toBe(200);
    const bearer = await call("GET", "/tasks", { headers: { authorization: `Bearer ${created.key}` } });
    expect(bearer.status).toBe(200);

    // A key cannot manage keys, members or the account.
    for (const [method, path, body] of [
      ["GET", "/api-keys", undefined],
      ["POST", "/api-keys", { name: "more" }],
      ["POST", "/members", { email: "x@test.local", name: "X", role: "member" }],
      ["GET", "/me", undefined],
    ] as const) {
      const res = await withKey(method, path, created.key, body);
      expect(res.status, `${method} ${path}`).toBe(403);
      expect(res.body.error.code).toBe("API_KEY_NOT_ALLOWED");
    }

    // Unknown key.
    const bad = await withKey("GET", "/tasks", `tfk_${"A".repeat(40)}`);
    expect(bad.status).toBe(401);
    expect(bad.body.error.code).toBe("INVALID_API_KEY");

    // Revoked key.
    expect((await call("DELETE", `/api-keys/${created.id}`, { user: admin, org })).status).toBe(200);
    expect((await withKey("GET", "/tasks", created.key)).status).toBe(401);
    expect((await call("DELETE", `/api-keys/${created.id}`, { user: admin, org })).status).toBe(404);
  });

  it("stop working when the creator is suspended", async () => {
    const org = await makeOrg();
    const admin = await makeUser(org, "Admin", "ADMIN");
    const admin2 = await makeUser(org, "Admin 2", "ADMIN");
    const { key } = await createKey(admin, org);
    expect((await withKey("GET", "/tasks", key)).status).toBe(200);

    const res = await call("PATCH", `/members/${admin.id}`, { user: admin2, org, body: { status: "SUSPENDED" } });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((await withKey("GET", "/tasks", key)).status).toBe(401);
  });
});

describe("import", () => {
  it("creates, then updates by externalId without duplicates", async () => {
    const org = await makeOrg();
    const admin = await makeUser(org, "Admin", "ADMIN");
    const dev = await makeUser(org, "Dev", "MEMBER");
    const { key } = await createKey(admin, org);

    const payload = {
      createMissingProjects: true,
      tasks: [
        {
          externalId: "JIRA-1",
          title: "Chuẩn bị báo cáo",
          priority: "P1",
          dueAt: "2030-01-10T09:00:00Z",
          project: "Báo cáo quý",
          assignees: [dev.email.toUpperCase()],
          labels: ["Gấp", "Kế toán"],
          checklist: ["Thu số liệu", { title: "Gửi sếp duyệt", done: false }],
        },
        { title: "Task không có externalId" },
      ],
    };
    const first = await withKey("POST", "/import/tasks", key, payload);
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(first.body.data).toMatchObject({ created: 2, updated: 0, unchanged: 0 });
    expect(first.body.data.createdProjects).toEqual(["Báo cáo quý"]);
    expect([...first.body.data.createdLabels].sort()).toEqual(["Gấp", "Kế toán"]);
    const id = first.body.data.items[0].id;

    const task = await call("GET", `/tasks/${id}`, { user: admin, org });
    expect(task.status).toBe(200);
    const t = task.body.data;
    expect(t).toMatchObject({ externalId: "JIRA-1", title: "Chuẩn bị báo cáo", priority: "P1" });
    expect(t.assignees.map((a: { id: string }) => a.id)).toEqual([dev.id]);
    expect(t.checklist.map((i: { title: string }) => i.title)).toEqual(["Thu số liệu", "Gửi sếp duyệt"]);
    expect(t.project.name).toBe("Báo cáo quý");
    expect(await notificationTypes(dev, org)).toContain("task.assigned");

    // Find it again by externalId.
    const found = await withKey("GET", "/tasks?externalId=JIRA-1", key);
    expect(found.body.data.items.map((x: { id: string }) => x.id)).toEqual([id]);

    // Same data again: nothing changes.
    const again = await withKey("POST", "/import/tasks", key, { tasks: [payload.tasks[0]] });
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body.data).toMatchObject({ created: 0, updated: 0, unchanged: 1 });
    expect(again.body.data.items[0]).toMatchObject({ id, action: "unchanged" });

    // Update: tick one item, add one, change status; untouched fields stay.
    const upd = await withKey("POST", "/import/tasks", key, {
      tasks: [
        {
          externalId: "JIRA-1",
          title: "Chuẩn bị báo cáo",
          status: "DOING",
          checklist: [{ title: "Thu số liệu", done: true }, "Gửi kế toán"],
        },
      ],
    });
    expect(upd.status, JSON.stringify(upd.body)).toBe(200);
    expect(upd.body.data).toMatchObject({ created: 0, updated: 1 });
    const after = (await call("GET", `/tasks/${id}`, { user: admin, org })).body.data;
    expect(after.status).toBe("DOING");
    expect(after.priority).toBe("P1");
    expect(after.assignees).toHaveLength(1);
    expect(after.checklist.map((i: { title: string; isDone: boolean }) => [i.title, i.isDone])).toEqual([
      ["Thu số liệu", true],
      ["Gửi sếp duyệt", false],
      ["Gửi kế toán", false],
    ]);

    const count = await env.DB.prepare("SELECT count(*) AS n FROM tasks WHERE organization_id = ?")
      .bind(org)
      .first<{ n: number }>();
    expect(count?.n).toBe(2);
  });

  it("writes nothing when any task is invalid", async () => {
    const org = await makeOrg();
    const admin = await makeUser(org, "Admin", "ADMIN");
    const { key } = await createKey(admin, org);

    const res = await withKey("POST", "/import/tasks", key, {
      tasks: [
        { externalId: "ok-1", title: "Hợp lệ" },
        { externalId: "bad-1", title: "" },
        { externalId: "bad-2", title: "Người lạ", assignees: ["stranger@nowhere.test"] },
        { externalId: "bad-3", title: "Dự án lạ", project: "Không tồn tại" },
        { externalId: "ok-1", title: "Trùng" },
        { title: "Sai trạng thái", status: "finished" },
      ],
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("IMPORT_INVALID");
    expect(res.body.error.details.map((e: { index: number }) => e.index).sort()).toEqual([1, 2, 3, 4, 5]);

    const count = await env.DB.prepare("SELECT count(*) AS n FROM tasks WHERE organization_id = ?")
      .bind(org)
      .first<{ n: number }>();
    expect(count?.n).toBe(0);

    const tooMany = await withKey("POST", "/import/tasks", key, {
      tasks: Array.from({ length: 101 }, (_, i) => ({ title: `T${i}` })),
    });
    expect(tooMany.status).toBe(400);
  });

  it("lets only leads create projects, and members import into existing ones", async () => {
    const org = await makeOrg();
    const lead = await makeUser(org, "Lead", "MANAGER");
    const member = await makeUser(org, "Member", "MEMBER");

    const denied = await call("POST", "/import/tasks", {
      user: member,
      org,
      body: { createMissingProjects: true, tasks: [{ title: "A", project: "Dự án mới" }] },
    });
    expect(denied.status).toBe(400);
    expect(denied.body.error.code).toBe("IMPORT_INVALID");

    const byLead = await call("POST", "/import/tasks", {
      user: lead,
      org,
      body: { createMissingProjects: true, tasks: [{ title: "A", project: "Dự án mới" }] },
    });
    expect(byLead.status, JSON.stringify(byLead.body)).toBe(200);

    const byMember = await call("POST", "/import/tasks", {
      user: member,
      org,
      body: { tasks: [{ title: "B", project: "dự án MỚI", labels: ["x"] }], createMissingLabels: false },
    });
    expect(byMember.status).toBe(400); // label "x" does not exist and may not be created

    const ok = await call("POST", "/import/tasks", {
      user: member,
      org,
      body: { tasks: [{ title: "B", project: "dự án MỚI" }] },
    });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.data.createdProjects).toEqual([]);
  });
});
