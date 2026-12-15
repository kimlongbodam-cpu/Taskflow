import { Hono } from "hono";
import { requireLead } from "../auth";
import type { AppEnv } from "../env";
import {
  AppError,
  date,
  has,
  newId,
  nowIso,
  ok,
  oneOf,
  optionalText,
  pathId,
  queryInt,
  readJson,
  requiredStr,
  requireText,
  searchable,
  searchPattern,
  str,
  uuid,
} from "../http";

const STATUSES = ["ACTIVE", "PAUSED", "DONE"] as const;

interface Row {
  id: string;
  organization_id: string;
  name: string;
  description: string | null;
  status: string;
  due_at: string | null;
  owner_id: string;
  owner_name: string;
  owner_email: string;
  owner_avatar: string | null;
  total: number;
  done: number;
  overdue: number;
  created_at: string;
  updated_at: string;
}

function toJson(r: Row) {
  const total = r.total ?? 0;
  const done = r.done ?? 0;
  return {
    id: r.id,
    organizationId: r.organization_id,
    name: r.name,
    description: r.description,
    status: r.status,
    dueAt: r.due_at,
    progress: total === 0 ? 0 : Math.floor((done * 100 + Math.floor(total / 2)) / total),
    owner: { id: r.owner_id, name: r.owner_name, email: r.owner_email, avatar: r.owner_avatar },
    taskStats: { total, done, open: total - done, overdue: r.overdue ?? 0 },
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

// Binds: ?1 = now (for "overdue"), ?2 = organization id.
const SELECT = `SELECT p.id, p.organization_id, p.name, p.description, p.status, p.due_at, p.owner_id,
    u.name AS owner_name, u.email AS owner_email, u.avatar AS owner_avatar,
    count(t.id) AS total,
    coalesce(sum(t.status = 'DONE'), 0) AS done,
    coalesce(sum(t.status <> 'DONE' AND t.due_at < ?1), 0) AS overdue,
    p.created_at, p.updated_at
  FROM projects p
  JOIN users u ON u.id = p.owner_id
  LEFT JOIN tasks t ON t.project_id = p.id AND t.deleted_at IS NULL
  WHERE p.organization_id = ?2 AND p.deleted_at IS NULL`;

const GROUP = " GROUP BY p.id";

async function fetchProject(db: D1Database, orgId: string, id: string) {
  const row = await db.prepare(`${SELECT} AND p.id = ?3${GROUP}`).bind(nowIso(), orgId, id).first<Row>();
  if (!row) throw AppError.notFound("PROJECT_NOT_FOUND", "Dự án không tồn tại");
  return row;
}

async function assertMember(db: D1Database, orgId: string, userId: string) {
  const row = await db
    .prepare("SELECT 1 AS ok FROM organization_members WHERE organization_id = ? AND user_id = ? AND status = 'ACTIVE'")
    .bind(orgId, userId)
    .first();
  if (!row) {
    throw AppError.badRequest("INVALID_OWNER", "Người phụ trách phải là thành viên đang hoạt động của team");
  }
}

const projectStatus = (v: string | undefined) => oneOf(v, STATUSES, "Trạng thái dự án");

export const projectRoutes = new Hono<AppEnv>()
  .get("/projects", async (c) => {
    const limit = queryInt(c, "limit", 100, 1, 200);
    const status = c.req.query("status") || null;
    const search = searchPattern(c.req.query("search")) ?? null;
    const { results } = await c.env.DB.prepare(
      `${SELECT} AND (?3 IS NULL OR p.status = ?3) AND (?4 IS NULL OR p.name_search LIKE ?4 ESCAPE '\\')${GROUP}
       ORDER BY (p.status = 'DONE'), p.due_at IS NULL, p.due_at, p.created_at DESC LIMIT ?5`,
    )
      .bind(nowIso(), c.get("orgId"), status, search, limit)
      .all<Row>();
    return ok(c, { items: results.map(toJson) });
  })

  .get("/projects/:id", async (c) => ok(c, toJson(await fetchProject(c.env.DB, c.get("orgId"), pathId(c, "id")))))

  .post("/projects", async (c) => {
    requireLead(c);
    const body = await readJson(c);
    const name = requireText(requiredStr(body, "name"), "Tên dự án", 2, 200);
    const description = optionalText(str(body, "description"), "Mô tả", 4000);
    const status = projectStatus(str(body, "status")) ?? "ACTIVE";
    const dueAt = date(body, "dueAt") ?? null;
    const db = c.env.DB;
    const orgId = c.get("orgId");
    const owner = uuid(body, "ownerId") ?? c.get("user").id;
    await assertMember(db, orgId, owner);
    const id = newId();
    await db
      .prepare(
        `INSERT INTO projects (id, organization_id, name, name_search, description, status, due_at, owner_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(id, orgId, name, searchable(name), description, status, dueAt, owner)
      .run();
    return ok(c, toJson(await fetchProject(db, orgId, id)));
  })

  .patch("/projects/:id", async (c) => {
    requireLead(c);
    const id = pathId(c, "id");
    const db = c.env.DB;
    const orgId = c.get("orgId");
    await fetchProject(db, orgId, id);
    const body = await readJson(c);
    const rawName = str(body, "name");
    const name = rawName === undefined ? null : requireText(rawName, "Tên dự án", 2, 200);
    const setDescription = has(body, "description");
    const description = setDescription ? optionalText(str(body, "description"), "Mô tả", 4000) : null;
    const status = projectStatus(str(body, "status")) ?? null;
    const setDue = has(body, "dueAt");
    const dueAt = setDue ? (date(body, "dueAt") ?? null) : null;
    const owner = uuid(body, "ownerId") ?? null;
    if (owner) await assertMember(db, orgId, owner);
    await db
      .prepare(
        `UPDATE projects SET
           name = COALESCE(?3, name),
           name_search = COALESCE(?4, name_search),
           description = CASE WHEN ?5 THEN ?6 ELSE description END,
           owner_id = COALESCE(?7, owner_id),
           due_at = CASE WHEN ?8 THEN ?9 ELSE due_at END,
           status = COALESCE(?10, status),
           updated_at = ?11
         WHERE id = ?1 AND organization_id = ?2 AND deleted_at IS NULL`,
      )
      .bind(
        id,
        orgId,
        name,
        name ? searchable(name) : null,
        setDescription ? 1 : 0,
        description,
        owner,
        setDue ? 1 : 0,
        dueAt,
        status,
        nowIso(),
      )
      .run();
    return ok(c, toJson(await fetchProject(db, orgId, id)));
  })

  .delete("/projects/:id", async (c) => {
    requireLead(c);
    const id = pathId(c, "id");
    const db = c.env.DB;
    const now = nowIso();
    const [deleted] = await db.batch([
      db
        .prepare("UPDATE projects SET deleted_at = ? WHERE id = ? AND organization_id = ? AND deleted_at IS NULL")
        .bind(now, id, c.get("orgId")),
      // Tasks stay; they simply no longer belong to a project.
      db
        .prepare(
          `UPDATE tasks SET project_id = NULL, version = version + 1, updated_at = ?
           WHERE project_id = ? AND organization_id = ?`,
        )
        .bind(now, id, c.get("orgId")),
    ]);
    if (!deleted.meta.changes) throw AppError.notFound("PROJECT_NOT_FOUND", "Dự án không tồn tại");
    return ok(c, { id, deleted: true });
  });
