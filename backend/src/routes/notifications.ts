import { Hono } from "hono";
import type { AppEnv } from "../env";
import { AppError, nowIso, ok, pathId, queryInt } from "../http";

interface Row {
  id: string;
  type: string;
  title: string;
  body: string;
  payload: string;
  read_at: string | null;
  created_at: string;
}

function toJson(r: Row) {
  let payload: unknown = {};
  try {
    payload = JSON.parse(r.payload);
  } catch {
    /* keep {} */
  }
  return { id: r.id, type: r.type, title: r.title, body: r.body, payload, readAt: r.read_at, createdAt: r.created_at };
}

const COLUMNS = "id, type, title, body, payload, read_at, created_at";

export const notificationRoutes = new Hono<AppEnv>()
  .get("/notifications", async (c) => {
    const limit = queryInt(c, "limit", 30, 1, 100);
    const db = c.env.DB;
    const orgId = c.get("orgId");
    const userId = c.get("user").id;
    const [items, unread] = await db.batch([
      db
        .prepare(
          `SELECT ${COLUMNS} FROM notifications WHERE organization_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT ?`,
        )
        .bind(orgId, userId, limit),
      db
        .prepare("SELECT count(*) AS n FROM notifications WHERE organization_id = ? AND user_id = ? AND read_at IS NULL")
        .bind(orgId, userId),
    ]);
    return ok(c, {
      items: (items.results as Row[]).map(toJson),
      unreadCount: (unread.results as { n: number }[])[0]?.n ?? 0,
    });
  })

  .post("/notifications/read-all", async (c) => {
    const result = await c.env.DB.prepare(
      "UPDATE notifications SET read_at = ? WHERE organization_id = ? AND user_id = ? AND read_at IS NULL",
    )
      .bind(nowIso(), c.get("orgId"), c.get("user").id)
      .run();
    return ok(c, { updated: result.meta.changes ?? 0 });
  })

  .post("/notifications/:id/read", async (c) => {
    const id = pathId(c, "id");
    const row = await c.env.DB.prepare(
      `UPDATE notifications SET read_at = COALESCE(read_at, ?)
       WHERE id = ? AND organization_id = ? AND user_id = ?
       RETURNING ${COLUMNS}`,
    )
      .bind(nowIso(), id, c.get("orgId"), c.get("user").id)
      .first<Row>();
    if (!row) throw AppError.notFound("NOTIFICATION_NOT_FOUND", "Thông báo không tồn tại");
    return ok(c, toJson(row));
  });
