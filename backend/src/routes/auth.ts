import { Hono } from "hono";
import { DUMMY_HASH, sha256Hex, signToken, verifyPassword, verifyToken } from "../auth";
import type { AppEnv, Config } from "../env";
import { config } from "../config";
import { AppError, newId, nowIso, ok, readJson, requiredStr } from "../http";

export const LOGIN_MAX_ATTEMPTS = 10;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

const invalidCredentials = () => AppError.unauthorized("INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng");

async function issueTokenPair(db: D1Database, cfg: Config, user: { id: string; email: string }) {
  const access = await signToken(user, "access", cfg);
  const refresh = await signToken(user, "refresh", cfg);
  await db
    .prepare("INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)")
    .bind(newId(), user.id, await sha256Hex(refresh), new Date(Date.now() + cfg.refreshTtl * 1000).toISOString())
    .run();
  return { accessToken: access, refreshToken: refresh, expiresIn: cfg.accessTtl, tokenType: "Bearer" };
}

export const authRoutes = new Hono<AppEnv>()
  .post("/auth/login", async (c) => {
    const body = await readJson(c);
    const email = requiredStr(body, "email").trim().toLowerCase();
    const password = requiredStr(body, "password");
    if (!email || !password) throw invalidCredentials();

    const db = c.env.DB;
    const key = `login:${email}`;
    const since = new Date(Date.now() - LOGIN_WINDOW_MS).toISOString();
    const attempts = await db
      .prepare("SELECT count(*) AS n FROM login_attempts WHERE key = ? AND attempted_at > ?")
      .bind(key, since)
      .first<{ n: number }>();
    if ((attempts?.n ?? 0) >= LOGIN_MAX_ATTEMPTS) {
      throw new AppError(429, "RATE_LIMITED", "Đăng nhập sai quá nhiều lần, vui lòng thử lại sau 15 phút");
    }
    await db.prepare("INSERT INTO login_attempts (key, attempted_at) VALUES (?, ?)").bind(key, nowIso()).run();

    const user = await db
      .prepare("SELECT id, email, password_hash, status FROM users WHERE email = ?")
      .bind(email)
      .first<{ id: string; email: string; password_hash: string; status: string }>();
    if (!user) {
      // Spend comparable time so unknown emails are not distinguishable by timing.
      await verifyPassword(password, DUMMY_HASH);
      throw invalidCredentials();
    }
    const valid = await verifyPassword(password, user.password_hash);
    if (!valid || user.status !== "ACTIVE") throw invalidCredentials();

    await db.prepare("DELETE FROM login_attempts WHERE key = ?").bind(key).run();
    return ok(c, await issueTokenPair(db, config(c), user));
  })

  .post("/auth/refresh", async (c) => {
    const body = await readJson(c);
    const token = requiredStr(body, "refreshToken");
    const cfg = config(c);
    const claims = await verifyToken(token, "refresh", cfg);
    if (!claims) throw AppError.unauthorized("INVALID_REFRESH_TOKEN", "Refresh token không hợp lệ hoặc đã hết hạn");

    const db = c.env.DB;
    const hash = await sha256Hex(token);
    const now = nowIso();
    // Atomically consume the token so two parallel refreshes cannot both succeed.
    const consumed = await db
      .prepare(
        `UPDATE refresh_tokens SET revoked_at = ?
         WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > ?
           AND user_id IN (SELECT id FROM users WHERE status = 'ACTIVE')
         RETURNING user_id`,
      )
      .bind(now, hash, now)
      .first<{ user_id: string }>();

    if (!consumed) {
      // A validly signed token that was already used: treat as theft and end every session of that user.
      const reused = await db
        .prepare("SELECT user_id FROM refresh_tokens WHERE token_hash = ? AND revoked_at IS NOT NULL")
        .bind(hash)
        .first<{ user_id: string }>();
      if (reused && reused.user_id === claims.sub) {
        await db
          .prepare("UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL")
          .bind(now, reused.user_id)
          .run();
        console.warn(`refresh token reuse detected for ${reused.user_id}; all sessions revoked`);
      }
      throw AppError.unauthorized("REFRESH_TOKEN_REVOKED", "Phiên đăng nhập đã bị thu hồi, vui lòng đăng nhập lại");
    }
    const user = await db
      .prepare("SELECT id, email FROM users WHERE id = ?")
      .bind(consumed.user_id)
      .first<{ id: string; email: string }>();
    if (!user) throw AppError.unauthorized("INVALID_REFRESH_TOKEN", "Refresh token không hợp lệ hoặc đã hết hạn");
    return ok(c, await issueTokenPair(db, cfg, user));
  })

  .post("/auth/logout", async (c) => {
    const body = await readJson(c);
    const token = requiredStr(body, "refreshToken");
    await c.env.DB.prepare("UPDATE refresh_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL")
      .bind(nowIso(), await sha256Hex(token))
      .run();
    return ok(c, { loggedOut: true });
  });
