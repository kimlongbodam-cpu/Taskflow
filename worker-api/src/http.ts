import type { Context, MiddlewareHandler } from "hono";
import { plainToInstance } from "class-transformer";
import { validate, type ValidationError } from "class-validator";
import { BadRequestException, ForbiddenException, HttpException, UnauthorizedException } from "@nestjs/common";
import { verify } from "hono/jwt";
import type { AppEnv } from "./types";

// ── Validation (mirrors Nest ValidationPipe{ whitelist, forbidNonWhitelisted, transform }) ──
function flatten(errors: ValidationError[], prefix = ""): string[] {
  return errors.flatMap((e) => {
    const path = prefix ? `${prefix}.${e.property}` : e.property;
    const own = Object.values(e.constraints ?? {}).map((m) => (prefix ? `${prefix}.${String(m)}` : String(m)));
    return [...own, ...flatten(e.children ?? [], path)];
  });
}

export async function validateDto<T extends object>(cls: new () => T, plain: unknown): Promise<T> {
  const instance = plainToInstance(cls, plain ?? {}) as T;
  const errors = await validate(instance, { whitelist: true, forbidNonWhitelisted: true });
  if (errors.length) {
    throw new BadRequestException({ message: flatten(errors), error: "Bad Request", statusCode: 400 });
  }
  return instance;
}

/** Query strings arrive as text; Nest converted them via design:type metadata. */
export function queryObject(c: Context) {
  const q: Record<string, unknown> = { ...c.req.query() };
  for (const key of ["limit", "page", "offset"]) {
    if (typeof q[key] === "string" && /^-?\d+$/.test(q[key] as string)) q[key] = Number(q[key]);
  }
  return q;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function uuidParam(c: Context, name: string) {
  const v = c.req.param(name) ?? "";
  if (!UUID_RE.test(v)) throw new BadRequestException("Validation failed (uuid is expected)");
  return v;
}

export async function jsonBody(c: Context) {
  const text = await c.req.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new BadRequestException("Unexpected token in JSON body");
  }
}

// ── Envelope + errors (mirrors ApiResponseInterceptor / ApiExceptionFilter) ──
export function ok(c: Context<AppEnv>, data: unknown, status: 200 | 201 = 200) {
  return c.json({ data: data ?? null, meta: { requestId: c.get("requestId") } }, status);
}

const STATUS_DEFAULT_CODE: Record<number, string> = {
  400: "VALIDATION_ERROR",
  401: "UNAUTHENTICATED",
  403: "FORBIDDEN",
  404: "RESOURCE_NOT_FOUND",
  409: "CONFLICT",
  429: "RATE_LIMITED",
};

export function errorResponse(err: unknown, c: Context<AppEnv>) {
  const status = err instanceof HttpException ? err.getStatus() : 500;
  const body = err instanceof HttpException ? err.getResponse() : null;
  let code = "INTERNAL_ERROR";
  let message = "Đã xảy ra lỗi nội bộ";
  let details: unknown;
  if (typeof body === "string") {
    message = body;
    code = STATUS_DEFAULT_CODE[status] ?? code;
  } else if (body && typeof body === "object") {
    const b = body as Record<string, unknown>;
    code = typeof b.code === "string" ? b.code : (STATUS_DEFAULT_CODE[status] ?? code);
    message = typeof b.message === "string" ? b.message : Array.isArray(b.message) ? b.message.join("; ") : message;
    details = b.details ?? (Array.isArray(b.message) ? { validation: b.message } : undefined);
  }
  const requestId = c.get("requestId") ?? "no-request-id";
  const line = `${c.req.method} ${new URL(c.req.url).pathname} status=${status} code=${code} requestId=${requestId} msg=${message}`;
  if (status >= 500) console.error(line, err instanceof Error ? err.stack : String(err));
  else console.warn(line);
  c.header("X-Request-Id", requestId);
  return c.json({ error: { code, message, ...(details === undefined ? {} : { details }) }, meta: { requestId } }, status as 400);
}

// ── Auth / org context / roles (mirrors JwtStrategy, OrganizationContextGuard, RolesGuard) ──
export async function verifyAccessToken(c: Context<AppEnv>, token: string) {
  let payload: { sub?: string; tokenType?: string };
  try {
    payload = (await verify(token, c.env.JWT_ACCESS_SECRET, "HS256")) as typeof payload;
  } catch {
    throw new UnauthorizedException();
  }
  if (payload.tokenType !== "access" || !payload.sub) throw new UnauthorizedException("Token không hợp lệ");
  const user = await c.get("db").user.findUnique({
    where: { id: payload.sub },
    select: { id: true, email: true, name: true, status: true },
  });
  if (!user || user.status !== "ACTIVE") throw new UnauthorizedException("Tài khoản không còn hoạt động");
  return user;
}

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const header = c.req.header("Authorization") ?? "";
  const token = header.replace(/^Bearer\s+/i, "").trim();
  if (!token || token === header) throw new UnauthorizedException();
  c.set("user", await verifyAccessToken(c, token));
  await next();
};

export async function resolveOrganization(c: Context<AppEnv>, organizationId: string | undefined, userId: string) {
  if (!organizationId) {
    throw new BadRequestException({ code: "ORGANIZATION_REQUIRED", message: "Thiếu header X-Organization-Id" });
  }
  const membership = await c.get("db").organizationMember.findUnique({
    where: { organizationId_userId: { organizationId, userId } },
    select: { role: true, status: true, organization: { select: { id: true, status: true } } },
  });
  if (!membership || membership.status !== "ACTIVE" || membership.organization.status !== "ACTIVE") {
    throw new ForbiddenException({ code: "ORGANIZATION_ACCESS_DENIED", message: "Bạn không có quyền truy cập tổ chức này" });
  }
  return { id: membership.organization.id, role: membership.role, membershipStatus: membership.status };
}

export const requireOrg: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set("org", await resolveOrganization(c, c.req.header("X-Organization-Id")?.trim(), c.get("user").id));
  await next();
};

export const roles =
  (...allowed: string[]): MiddlewareHandler<AppEnv> =>
  async (c, next) => {
    if (!allowed.includes(c.get("org")?.role)) {
      throw new ForbiddenException({ code: "ROLE_REQUIRED", message: "Vai trò hiện tại không được phép thực hiện hành động này" });
    }
    await next();
  };
