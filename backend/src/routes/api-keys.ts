//! Team API keys, so other systems and scripts can push data into TeamFlow.

import { Hono, type MiddlewareHandler } from "hono";
import { API_KEY_PREFIX, generateApiKey, requireAdmin, requireSession, sha256Hex } from "../auth";
import type { AppEnv } from "../env";
import { AppError, newId, nowIso, ok, pathId, readJson, requiredStr, requireText } from "../http";

const MAX_ACTIVE_KEYS = 20;

interface Row {
  id: string;
  name: string;
  prefix: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
  creator_id: string;
  creator_name: string;
}

const toJson = (r: Row) => ({
  id: r.id,
  name: r.name,
  prefix: r.prefix,
  createdBy: { id: r.creator_id, name: r.creator_name },
  createdAt: r.created_at,
  lastUsedAt: r.last_used_at,
  revokedAt: r.revoked_at,
});

const SELECT = `SELECT k.id, k.name, k.prefix, k.created_at, k.last_used_at, k.revoked_at,
    u.id AS creator_id, u.name AS creator_name
  FROM api_keys k JOIN users u ON u.id = k.created_by
  WHERE k.organization_id = ?`;

// Managing keys needs a signed-in Admin; a key cannot mint or revoke keys.
// (Scoped paths, not "*": this app is mounted at "/" and "*" would leak to other routes.)
const adminSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  requireSession(c);
  requireAdmin(c);
  await next();
};

export const apiKeyRoutes = new Hono<AppEnv>()
  .use("/api-keys", adminSession)
  .use("/api-keys/*", adminSession)

  .get("/api-keys", async (c) => {
    const { results } = await c.env.DB.prepare(`${SELECT} ORDER BY k.revoked_at IS NOT NULL, k.created_at DESC`)
      .bind(c.get("orgId"))
      .all<Row>();
    return ok(c, results.map(toJson));
  })

  .post("/api-keys", async (c) => {
    const name = requireText(requiredStr(await readJson(c), "name"), "Tên key", 1, 80);
    const db = c.env.DB;
    const orgId = c.get("orgId");
    const active = await db
      .prepare("SELECT count(*) AS n FROM api_keys WHERE organization_id = ? AND revoked_at IS NULL")
      .bind(orgId)
      .first<{ n: number }>();
    if ((active?.n ?? 0) >= MAX_ACTIVE_KEYS) {
      throw AppError.badRequest("API_KEY_LIMIT", `Mỗi team tối đa ${MAX_ACTIVE_KEYS} API key đang dùng`);
    }
    const key = generateApiKey();
    const id = newId();
    await db
      .prepare("INSERT INTO api_keys (id, organization_id, created_by, name, prefix, key_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(id, orgId, c.get("user").id, name, key.slice(0, API_KEY_PREFIX.length + 6), await sha256Hex(key), nowIso())
      .run();
    const row = await db.prepare(`${SELECT} AND k.id = ?`).bind(orgId, id).first<Row>();
    if (!row) throw AppError.internal();
    // The full key is returned only here; afterwards only its prefix is visible.
    return ok(c, { ...toJson(row), key });
  })

  .delete("/api-keys/:id", async (c) => {
    const id = pathId(c, "id");
    const result = await c.env.DB.prepare(
      "UPDATE api_keys SET revoked_at = ? WHERE id = ? AND organization_id = ? AND revoked_at IS NULL",
    )
      .bind(nowIso(), id, c.get("orgId"))
      .run();
    if (!result.meta.changes) throw AppError.notFound("API_KEY_NOT_FOUND", "API key không tồn tại hoặc đã bị thu hồi");
    return ok(c, { id, revoked: true });
  });
