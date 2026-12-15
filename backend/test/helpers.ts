//! Shared helpers for the API tests: a fetch wrapper and fixtures that create a
//! fresh team and users directly in D1.

import { env, exports } from "cloudflare:workers";
import { expect } from "vitest";
import { hashPassword } from "../src/auth";

/** The Worker under test (its default export). */
export const SELF = (exports as unknown as { default: Fetcher }).default;
export const PASSWORD = "Secret-pass-1";

export interface User {
  id: string;
  email: string;
  token: string;
}

export interface Res {
  status: number;
  body: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  headers: Headers;
}

export async function call(
  method: string,
  path: string,
  opts: { user?: User; org?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<Res> {
  const headers: Record<string, string> = { ...opts.headers };
  if (opts.user) headers.authorization = `Bearer ${opts.user.token}`;
  if (opts.org) headers["x-organization-id"] = opts.org;
  let body: BodyInit | undefined;
  if (opts.body instanceof FormData) body = opts.body;
  else if (opts.body !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  const res = await SELF.fetch(`http://example.com/api/v1${path}`, { method, headers, body });
  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed, headers: res.headers };
}

export async function makeOrg(): Promise<string> {
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO organizations (id, name, slug) VALUES (?, 'Test team', ?)")
    .bind(id, `t-${id}`)
    .run();
  return id;
}

export const passwordHash = hashPassword(PASSWORD);

export async function makeUser(org: string, name: string, role: string): Promise<User> {
  const id = crypto.randomUUID();
  const email = `${id}@test.local`;
  await env.DB.batch([
    env.DB.prepare("INSERT INTO users (id, email, name, password_hash) VALUES (?, ?, ?, ?)").bind(
      id,
      email,
      name,
      await passwordHash,
    ),
    env.DB.prepare("INSERT INTO organization_members (organization_id, user_id, role) VALUES (?, ?, ?)").bind(
      org,
      id,
      role,
    ),
  ]);
  const res = await call("POST", "/auth/login", { body: { email, password: PASSWORD } });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return { id, email, token: res.body.data.accessToken };
}

export async function notificationTypes(user: User, org: string): Promise<string[]> {
  const res = await call("GET", "/notifications?limit=100", { user, org });
  expect(res.status).toBe(200);
  return res.body.data.items.map((n: { type: string }) => n.type);
}
