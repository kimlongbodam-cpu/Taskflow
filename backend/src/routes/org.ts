import { Hono } from "hono";
import { hashPassword, requireAdmin, requireLead, requireSession } from "../auth";
import { ROLES, type AppEnv, type Role } from "../env";
import { AppError, newId, nowIso, ok, oneOf, pathId, readJson, requiredStr, requireText, str } from "../http";
import { insertNotifications, isValidTimeZone } from "../notify";

interface MembershipRow {
  role: string;
  status: string;
  joined_at: string;
  id: string;
  name: string;
  slug: string;
  timezone: string;
  org_status: string;
}

const MEMBERSHIP_SELECT = `SELECT m.role, m.status, m.joined_at, o.id, o.name, o.slug, o.timezone, o.status AS org_status
  FROM organization_members m JOIN organizations o ON o.id = m.organization_id
  WHERE m.user_id = ?`;

interface MemberRow {
  id: string;
  name: string;
  email: string;
  avatar: string | null;
  role: string;
  status: string;
  joined_at: string;
}

const memberJson = (r: MemberRow) => ({
  id: r.id,
  name: r.name,
  email: r.email,
  avatar: r.avatar,
  role: r.role,
  status: r.status,
  joinedAt: r.joined_at,
});

const MEMBER_SELECT = `SELECT u.id, u.name, u.email, u.avatar, m.role, m.status, m.joined_at
  FROM organization_members m JOIN users u ON u.id = m.user_id
  WHERE m.organization_id = ?`;

function fetchMember(db: D1Database, orgId: string, userId: string) {
  return db.prepare(`${MEMBER_SELECT} AND m.user_id = ?`).bind(orgId, userId).first<MemberRow>();
}

async function orgInfo(db: D1Database, orgId: string, role: Role) {
  const o = await db
    .prepare("SELECT id, name, slug, timezone, status FROM organizations WHERE id = ?")
    .bind(orgId)
    .first<{ id: string; name: string; slug: string; timezone: string; status: string }>();
  if (!o) throw AppError.internal();
  return { ...o, role };
}

function temporaryPassword(): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  // 62 symbols: the modulo bias is negligible for a one-time password.
  return `Tf-${[...bytes].map((b) => alphabet[b % alphabet.length]).join("")}`;
}

/** Routes for the signed-in user, independent of any team. */
export const meRoutes = new Hono<AppEnv>()
  .get("/me", async (c) => {
    // A key must not reveal which other teams its creator belongs to.
    requireSession(c);
    const user = c.get("user");
    const { results } = await c.env.DB.prepare(`${MEMBERSHIP_SELECT} ORDER BY m.joined_at`)
      .bind(user.id)
      .all<MembershipRow>();
    return ok(c, {
      ...user,
      memberships: results.map((r) => ({
        role: r.role,
        status: r.status,
        joinedAt: r.joined_at,
        organization: { id: r.id, name: r.name, slug: r.slug, timezone: r.timezone, status: r.org_status },
      })),
    });
  })
  .get("/organizations", async (c) => {
    requireSession(c);
    const { results } = await c.env.DB.prepare(
      `${MEMBERSHIP_SELECT} AND m.status = 'ACTIVE' AND o.status = 'ACTIVE' ORDER BY m.joined_at`,
    )
      .bind(c.get("user").id)
      .all<MembershipRow>();
    return ok(
      c,
      results.map((r) => ({
        role: r.role,
        organization: { id: r.id, name: r.name, slug: r.slug, timezone: r.timezone },
      })),
    );
  });

/** Team-scoped routes (behind `requireOrg`). */
export const orgRoutes = new Hono<AppEnv>()
  .get("/organization", async (c) => ok(c, await orgInfo(c.env.DB, c.get("orgId"), c.get("role"))))

  .patch("/organization", async (c) => {
    requireSession(c);
    requireAdmin(c);
    const body = await readJson(c);
    const rawName = str(body, "name");
    const rawTz = str(body, "timezone");
    const name = rawName === undefined ? null : requireText(rawName, "Tên tổ chức", 2, 200);
    const timezone = rawTz === undefined ? null : requireText(rawTz, "Múi giờ", 2, 80);
    if (timezone && !isValidTimeZone(timezone)) {
      throw AppError.validation("Múi giờ không hợp lệ (ví dụ: Asia/Ho_Chi_Minh)");
    }
    await c.env.DB.prepare(
      "UPDATE organizations SET name = COALESCE(?, name), timezone = COALESCE(?, timezone) WHERE id = ?",
    )
      .bind(name, timezone, c.get("orgId"))
      .run();
    return ok(c, await orgInfo(c.env.DB, c.get("orgId"), c.get("role")));
  })

  .get("/members", async (c) => {
    const status = c.req.query("status") || null;
    const { results } = await c.env.DB.prepare(`${MEMBER_SELECT} AND (? IS NULL OR m.status = ?) ORDER BY u.name`)
      .bind(c.get("orgId"), status, status)
      .all<MemberRow>();
    return ok(c, results.map(memberJson));
  })

  .post("/members", async (c) => {
    requireSession(c);
    requireLead(c);
    const body = await readJson(c);
    const email = requiredStr(body, "email").trim().toLowerCase();
    if (email.length > 200 || !email.includes("@") || email.startsWith("@") || email.endsWith("@")) {
      throw AppError.validation("Email không hợp lệ");
    }
    const name = requireText(requiredStr(body, "name"), "Tên", 1, 120);
    const role = oneOf<Role>(str(body, "role"), ROLES, "Vai trò") ?? "MEMBER";
    if (role === "ADMIN" && c.get("role") !== "ADMIN") {
      throw AppError.forbidden("CANNOT_ASSIGN_ADMIN", "Chỉ Admin được mời thành viên với vai trò Admin");
    }
    const db = c.env.DB;
    const orgId = c.get("orgId");
    const actor = c.get("user");

    const existing = await db.prepare("SELECT id FROM users WHERE email = ?").bind(email).first<{ id: string }>();
    let tempPassword: string | undefined;
    let userId: string;
    if (existing) {
      // An existing account keeps its own name: other teams must not be able to rename it.
      userId = existing.id;
    } else {
      tempPassword = temporaryPassword();
      userId = newId();
      const created = await db
        .prepare("INSERT INTO users (id, email, name, password_hash) VALUES (?, ?, ?, ?) ON CONFLICT (email) DO NOTHING")
        .bind(userId, email, name, await hashPassword(tempPassword))
        .run();
      if (!created.meta.changes) throw AppError.conflict("MEMBER_EXISTS", "Email này vừa được tạo, hãy thử lại");
    }

    const member = await fetchMember(db, orgId, userId);
    if (member?.status === "ACTIVE") {
      throw AppError.conflict("MEMBER_EXISTS", "Người này đã là thành viên của team");
    }
    const notify = insertNotifications(db, [
      {
        orgId,
        userId,
        type: "member.invited",
        title: "Bạn đã được thêm vào team",
        body: `${actor.name} đã thêm bạn vào team`,
        payload: {},
        dedupeKey: `member.invited:${userId}:${newId()}`,
      },
    ])!;
    await db.batch([
      db
        .prepare(
          `INSERT INTO organization_members (organization_id, user_id, role, status, joined_at) VALUES (?, ?, ?, 'ACTIVE', ?)
           ON CONFLICT (organization_id, user_id) DO UPDATE SET role = excluded.role, status = 'ACTIVE', joined_at = excluded.joined_at`,
        )
        .bind(orgId, userId, role, nowIso()),
      notify,
    ]);

    const saved = await fetchMember(db, orgId, userId);
    if (!saved) throw AppError.internal();
    return ok(c, tempPassword ? { ...memberJson(saved), temporaryPassword: tempPassword } : memberJson(saved));
  })

  .patch("/members/:userId", async (c) => {
    requireSession(c);
    requireAdmin(c);
    const userId = pathId(c, "userId");
    const body = await readJson(c);
    const role = oneOf<Role>(str(body, "role"), ROLES, "Vai trò");
    const rawStatus = str(body, "status");
    if (rawStatus !== undefined && rawStatus !== "ACTIVE" && rawStatus !== "SUSPENDED") {
      throw AppError.validation("Trạng thái phải là ACTIVE hoặc SUSPENDED");
    }
    const db = c.env.DB;
    const orgId = c.get("orgId");
    const existing = await fetchMember(db, orgId, userId);
    if (!existing) throw AppError.notFound("MEMBER_NOT_FOUND", "Thành viên không tồn tại");

    // One statement, so the "last admin" check cannot race with another change
    // (D1 runs each statement atomically against a single SQLite database).
    const result = await db
      .prepare(
        `UPDATE organization_members SET role = COALESCE(?1, role), status = COALESCE(?2, status)
         WHERE organization_id = ?3 AND user_id = ?4
           AND NOT (
             role = 'ADMIN' AND status = 'ACTIVE'
             AND (COALESCE(?1, 'ADMIN') <> 'ADMIN' OR COALESCE(?2, 'ACTIVE') = 'SUSPENDED')
             AND (SELECT count(*) FROM organization_members
                  WHERE organization_id = ?3 AND role = 'ADMIN' AND status = 'ACTIVE') <= 1
           )`,
      )
      .bind(role ?? null, rawStatus ?? null, orgId, userId)
      .run();
    if (!result.meta.changes) {
      throw AppError.badRequest("LAST_ADMIN", "Team phải còn ít nhất một Admin");
    }
    const saved = await fetchMember(db, orgId, userId);
    if (!saved) throw AppError.internal();
    return ok(c, memberJson(saved));
  });
