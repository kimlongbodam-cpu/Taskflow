//! Response envelope, API errors and small input validators shared by handlers.

import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { AppEnv } from "./env";

export class AppError extends Error {
  constructor(
    public status: ContentfulStatusCode,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }

  static badRequest(code: string, message: string) {
    return new AppError(400, code, message);
  }
  static validation(message: string) {
    return new AppError(400, "VALIDATION_ERROR", message);
  }
  static unauthorized(code: string, message: string) {
    return new AppError(401, code, message);
  }
  static forbidden(code: string, message: string) {
    return new AppError(403, code, message);
  }
  static notFound(code: string, message: string) {
    return new AppError(404, code, message);
  }
  static conflict(code: string, message: string) {
    return new AppError(409, code, message);
  }
  static internal() {
    return new AppError(500, "INTERNAL_ERROR", "Đã xảy ra lỗi nội bộ");
  }
}

type Ctx = Context<AppEnv>;

/** Successful API payload, wrapped in the standard envelope. */
export function ok(c: Ctx, data: unknown) {
  return c.json({ data, meta: { requestId: c.get("requestId") } });
}

export function errorResponse(c: Ctx, err: AppError) {
  const error: Record<string, unknown> = { code: err.code, message: err.message };
  if (err.details !== undefined) error.details = err.details;
  return c.json({ error, meta: { requestId: c.get("requestId") ?? "no-request-id" } }, err.status);
}

export const nowIso = () => new Date().toISOString();
export const newId = () => crypto.randomUUID();

// ─── Input validation ───────────────────────────────────────────────────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v);

export type Body = Record<string, unknown>;

/** Parses a JSON object body, rejecting anything else with VALIDATION_ERROR. */
export async function readJson(c: Ctx): Promise<Body> {
  let value: unknown;
  try {
    value = await c.req.json();
  } catch {
    throw AppError.validation("Dữ liệu gửi lên không hợp lệ: cần JSON");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw AppError.validation("Dữ liệu gửi lên không hợp lệ: cần một đối tượng JSON");
  }
  return value as Body;
}

/** True when the key is present in the body, even with a null value (PATCH semantics). */
export const has = (body: Body, key: string) => Object.prototype.hasOwnProperty.call(body, key);

const typeError = (field: string, expected: string) =>
  AppError.validation(`Dữ liệu gửi lên không hợp lệ: ${field} phải là ${expected}`);

/** Optional string field: undefined/null → undefined. */
export function str(body: Body, field: string): string | undefined {
  const v = body[field];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "string") throw typeError(field, "chuỗi");
  return v;
}

export function requiredStr(body: Body, field: string): string {
  const v = str(body, field);
  if (v === undefined) throw AppError.validation(`Dữ liệu gửi lên không hợp lệ: thiếu ${field}`);
  return v;
}

export function bool(body: Body, field: string): boolean | undefined {
  const v = body[field];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "boolean") throw typeError(field, "true/false");
  return v;
}

export function int(body: Body, field: string): number | undefined {
  const v = body[field];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "number" || !Number.isInteger(v)) throw typeError(field, "số nguyên");
  return v;
}

export function uuid(body: Body, field: string): string | undefined {
  const v = body[field];
  if (v === undefined || v === null) return undefined;
  if (!isUuid(v)) throw typeError(field, "UUID");
  return v.toLowerCase();
}

export function uuidList(body: Body, field: string): string[] | undefined {
  const v = body[field];
  if (v === undefined || v === null) return undefined;
  if (!Array.isArray(v) || !v.every(isUuid)) throw typeError(field, "danh sách UUID");
  return [...new Set(v.map((x) => x.toLowerCase()))];
}

/** RFC 3339 timestamp with an explicit offset, normalised to UTC ISO. */
export function date(body: Body, field: string): string | undefined {
  const v = body[field];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v) || !/(Z|[+-]\d{2}:?\d{2})$/i.test(v)) {
    throw typeError(field, "thời gian ISO-8601 có múi giờ");
  }
  const ms = Date.parse(v);
  if (Number.isNaN(ms)) throw typeError(field, "thời gian hợp lệ");
  return new Date(ms).toISOString();
}

const charCount = (s: string) => [...s].length;

export function requireText(value: string, label: string, min: number, max: number): string {
  const trimmed = value.trim();
  const len = charCount(trimmed);
  if (len < min || len > max) {
    throw AppError.validation(`${label} phải dài từ ${min} đến ${max} ký tự`);
  }
  return trimmed;
}

export function optionalText(value: string | undefined, label: string, max: number): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  if (charCount(trimmed) > max) throw AppError.validation(`${label} tối đa ${max} ký tự`);
  return trimmed;
}

export function oneOf<T extends string>(value: string | undefined, allowed: readonly T[], label: string): T | undefined {
  if (value === undefined) return undefined;
  if (!(allowed as readonly string[]).includes(value)) throw AppError.validation(`${label} không hợp lệ`);
  return value as T;
}

export function pathId(c: Ctx, name: string): string {
  const v = c.req.param(name);
  if (!isUuid(v)) throw AppError.validation("Mã định danh trên đường dẫn không hợp lệ");
  return v.toLowerCase();
}

export function queryInt(c: Ctx, name: string, fallback: number, min: number, max: number): number {
  const raw = c.req.query(name);
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n)) throw AppError.validation(`Tham số không hợp lệ: ${name}`);
  return Math.min(max, Math.max(min, n));
}

export function queryUuid(c: Ctx, name: string): string | undefined {
  const raw = c.req.query(name);
  if (raw === undefined || raw === "") return undefined;
  if (!isUuid(raw)) throw AppError.validation(`Tham số không hợp lệ: ${name}`);
  return raw.toLowerCase();
}

export function queryBool(c: Ctx, name: string): boolean {
  const raw = c.req.query(name);
  if (raw === undefined || raw === "" || raw === "false") return false;
  if (raw === "true") return true;
  throw AppError.validation(`Tham số không hợp lệ: ${name}`);
}

/** Escapes LIKE wildcards; use with `ESCAPE '\'`. */
export const escapeLike = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

/** Lower-cased search pattern (Unicode-aware, unlike SQLite's lower()). */
export function searchPattern(raw: string | undefined): string | undefined {
  const s = raw?.trim();
  return s ? `%${escapeLike(s.toLocaleLowerCase("vi"))}%` : undefined;
}

export const searchable = (...parts: (string | null | undefined)[]) =>
  parts.filter(Boolean).join("\n").toLocaleLowerCase("vi");
