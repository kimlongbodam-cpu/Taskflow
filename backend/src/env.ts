export interface Env {
  DB: D1Database;
  /** Optional: without an R2 bucket, file attachments are turned off. */
  FILES?: R2Bucket;
  JWT_ACCESS_SECRET: string;
  JWT_REFRESH_SECRET: string;
  JWT_ACCESS_TTL_SECONDS?: string;
  JWT_REFRESH_TTL_SECONDS?: string;
  /** Origin of a separately hosted frontend (local `next dev`); empty when same-origin. */
  FRONTEND_ORIGIN?: string;
}

export type Role = "ADMIN" | "MANAGER" | "MEMBER";
export const ROLES: readonly Role[] = ["ADMIN", "MANAGER", "MEMBER"];

export interface AuthUser {
  id: string;
  email: string;
  name: string;
}

export type AppEnv = {
  Bindings: Env;
  Variables: {
    requestId: string;
    user: AuthUser;
    orgId: string;
    role: Role;
    /** Set when the request authenticated with a team API key instead of a session. */
    apiKeyId: string | undefined;
  };
};

export interface Config {
  accessSecret: string;
  refreshSecret: string;
  accessTtl: number;
  refreshTtl: number;
}

function positiveInt(raw: string | undefined, fallback: number, name: string): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) throw new Error(`${name} không hợp lệ: ${raw}`);
  return n;
}

/** Reads and validates settings; throws with a readable message when misconfigured. */
export function loadConfig(env: Env): Config {
  const accessSecret = env.JWT_ACCESS_SECRET ?? "";
  const refreshSecret = env.JWT_REFRESH_SECRET ?? "";
  if (accessSecret.length < 32 || refreshSecret.length < 32) {
    throw new Error("JWT_ACCESS_SECRET và JWT_REFRESH_SECRET phải dài ít nhất 32 ký tự");
  }
  if (accessSecret === refreshSecret) {
    throw new Error("JWT_ACCESS_SECRET và JWT_REFRESH_SECRET phải khác nhau");
  }
  return {
    accessSecret,
    refreshSecret,
    accessTtl: positiveInt(env.JWT_ACCESS_TTL_SECONDS, 900, "JWT_ACCESS_TTL_SECONDS"),
    refreshTtl: positiveInt(env.JWT_REFRESH_TTL_SECONDS, 604_800, "JWT_REFRESH_TTL_SECONDS"),
  };
}
