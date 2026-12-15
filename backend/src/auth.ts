//! Passwords (PBKDF2 via Web Crypto), JWTs, and the middleware that enforces
//! authentication and team membership.

import type { Context, MiddlewareHandler } from "hono";
import { sign, verify } from "hono/jwt";
import type { AppEnv, AuthUser, Config, Role } from "./env";
import { AppError, isUuid } from "./http";

// ─── Passwords ──────────────────────────────────────────────────────────────

/**
 * Workers Free allows 10 ms of CPU per request, which rules out bcrypt.
 * PBKDF2-SHA256 runs natively; 30k iterations take about 5 ms, leaving room for
 * the rest of the login request. Login is rate-limited, and the iteration count
 * is stored in each hash so it can be raised later (e.g. on the paid plan)
 * without breaking existing passwords.
 */
export const PBKDF2_ITERATIONS = 30_000;

const enc = new TextEncoder();
const toB64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromB64 = (s: string) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

export async function hashPassword(password: string, iterations = PBKDF2_ITERATIONS): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, iterations);
  return `pbkdf2-sha256$${iterations}$${toB64(salt)}$${toB64(hash)}`;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, iter, salt, hash] = stored.split("$");
  const iterations = Number(iter);
  if (scheme !== "pbkdf2-sha256" || !Number.isInteger(iterations) || iterations < 1 || !salt || !hash) {
    return false;
  }
  try {
    return constantTimeEqual(await pbkdf2(password, fromB64(salt), iterations), fromB64(hash));
  } catch {
    return false;
  }
}

/** Fixed hash so unknown emails cost the same time as wrong passwords. */
export const DUMMY_HASH = `pbkdf2-sha256$${PBKDF2_ITERATIONS}$${toB64(new Uint8Array(16))}$${toB64(new Uint8Array(32))}`;

// ─── Tokens ─────────────────────────────────────────────────────────────────

export type TokenType = "access" | "refresh";

export interface Claims {
  sub: string;
  email: string;
  tokenType: TokenType;
  jti: string;
  iat: number;
  exp: number;
}

export function signToken(user: { id: string; email: string }, type: TokenType, cfg: Config): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const claims: Claims = {
    sub: user.id,
    email: user.email,
    tokenType: type,
    jti: crypto.randomUUID(),
    iat: now,
    exp: now + (type === "access" ? cfg.accessTtl : cfg.refreshTtl),
  };
  return sign({ ...claims }, type === "access" ? cfg.accessSecret : cfg.refreshSecret, "HS256");
}

export async function verifyToken(token: string, type: TokenType, cfg: Config): Promise<Claims | null> {
  try {
    const payload = (await verify(token, type === "access" ? cfg.accessSecret : cfg.refreshSecret, "HS256")) as unknown as Claims;
    return payload.tokenType === type && isUuid(payload.sub) ? payload : null;
  } catch {
    return null;
  }
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ─── Middleware ─────────────────────────────────────────────────────────────

export const isLead = (role: Role) => role === "ADMIN" || role === "MANAGER";

export function requireLead(c: Context<AppEnv>) {
  if (!isLead(c.get("role"))) {
    throw AppError.forbidden("ROLE_REQUIRED", "Chỉ Admin hoặc Quản lý được thực hiện hành động này");
  }
}

export function requireAdmin(c: Context<AppEnv>) {
  if (c.get("role") !== "ADMIN") {
    throw AppError.forbidden("ROLE_REQUIRED", "Chỉ Admin được thực hiện hành động này");
  }
}

/** Team API keys look like `tfk_<random>`; only their SHA-256 is stored. */
export const API_KEY_PREFIX = "tfk_";

export function generateApiKey(): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  // 248 = 4 × 62: rejecting bytes above it keeps every symbol equally likely.
  const out: string[] = [];
  while (out.length < 40) {
    for (const b of crypto.getRandomValues(new Uint8Array(48))) {
      if (b < 248 && out.length < 40) out.push(alphabet[b % 62]);
    }
  }
  return API_KEY_PREFIX + out.join("");
}

/** `X-Api-Key: tfk_…` or `Authorization: Bearer <access token | tfk_…>`. */
function readCredential(c: Context<AppEnv>): string | undefined {
  const apiKey = c.req.header("x-api-key")?.trim();
  if (apiKey) return apiKey;
  const match = /^bearer\s+(.+)$/i.exec((c.req.header("authorization") ?? "").trim());
  return match?.[1].trim() || undefined;
}

interface ApiKeyRow {
  key_id: string;
  organization_id: string;
  role: Role;
  id: string;
  email: string;
  name: string;
  last_used_at: string | null;
}

const LAST_USED_RESOLUTION_MS = 60 * 60 * 1000;

/**
 * Accepts a session access token or a team API key; sets `user` (for a key: the
 * person who created it) and, for a key, also the team and role.
 */
export function requireUser(getConfig: (c: Context<AppEnv>) => Config): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const token = readCredential(c);
    if (!token) throw AppError.unauthorized("UNAUTHENTICATED", "Bạn cần đăng nhập để tiếp tục");

    if (token.startsWith(API_KEY_PREFIX)) {
      const db = c.env.DB;
      const key = await db
        .prepare(
          `SELECT k.id AS key_id, k.organization_id, m.role, u.id, u.email, u.name, k.last_used_at
           FROM api_keys k
           JOIN users u ON u.id = k.created_by AND u.status = 'ACTIVE'
           JOIN organization_members m ON m.organization_id = k.organization_id AND m.user_id = k.created_by AND m.status = 'ACTIVE'
           JOIN organizations o ON o.id = k.organization_id AND o.status = 'ACTIVE'
           WHERE k.key_hash = ? AND k.revoked_at IS NULL`,
        )
        .bind(await sha256Hex(token))
        .first<ApiKeyRow>();
      if (!key) throw AppError.unauthorized("INVALID_API_KEY", "API key không hợp lệ hoặc đã bị thu hồi");
      c.set("user", { id: key.id, email: key.email, name: key.name });
      c.set("orgId", key.organization_id);
      c.set("role", key.role);
      c.set("apiKeyId", key.key_id);
      // Record usage at most hourly so busy integrations do not spend the D1 write quota.
      const now = Date.now();
      if (!key.last_used_at || Date.parse(key.last_used_at) < now - LAST_USED_RESOLUTION_MS) {
        const touch = db
          .prepare("UPDATE api_keys SET last_used_at = ? WHERE id = ?")
          .bind(new Date(now).toISOString(), key.key_id)
          .run();
        try {
          c.executionCtx.waitUntil(touch);
        } catch {
          await touch;
        }
      }
      return next();
    }

    const claims = await verifyToken(token, "access", getConfig(c));
    if (!claims) {
      throw AppError.unauthorized("UNAUTHENTICATED", "Phiên đăng nhập không hợp lệ hoặc đã hết hạn");
    }
    const user = await c.env.DB.prepare("SELECT id, email, name FROM users WHERE id = ? AND status = 'ACTIVE'")
      .bind(claims.sub)
      .first<AuthUser>();
    if (!user) throw AppError.unauthorized("UNAUTHENTICATED", "Tài khoản không còn hoạt động");
    c.set("user", user);
    await next();
  };
}

/** Account and team administration needs a signed-in person, not an API key. */
export function requireSession(c: Context<AppEnv>) {
  if (c.get("apiKeyId")) {
    throw AppError.forbidden("API_KEY_NOT_ALLOWED", "Thao tác này cần đăng nhập, không dùng được API key");
  }
}

/**
 * Requires `X-Organization-Id` naming an active team the user actively belongs to.
 * An API key already belongs to one team, so the header is optional with a key.
 */
export const requireOrg: MiddlewareHandler<AppEnv> = async (c, next) => {
  const raw = c.req.header("x-organization-id")?.trim();
  const denied = () => AppError.forbidden("ORGANIZATION_ACCESS_DENIED", "Bạn không có quyền truy cập tổ chức này");
  if (c.get("apiKeyId")) {
    if (raw && raw.toLowerCase() !== c.get("orgId")) throw denied();
    return next();
  }
  if (!raw) throw AppError.badRequest("ORGANIZATION_REQUIRED", "Thiếu header X-Organization-Id");
  if (!isUuid(raw)) throw denied();
  const orgId = raw.toLowerCase();
  const row = await c.env.DB.prepare(
    `SELECT m.role FROM organization_members m
     JOIN organizations o ON o.id = m.organization_id
     WHERE m.organization_id = ? AND m.user_id = ? AND m.status = 'ACTIVE' AND o.status = 'ACTIVE'`,
  )
    .bind(orgId, c.get("user").id)
    .first<{ role: Role }>();
  if (!row) throw denied();
  c.set("orgId", orgId);
  c.set("role", row.role);
  await next();
};
