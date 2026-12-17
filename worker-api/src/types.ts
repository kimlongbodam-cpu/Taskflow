import type { Db } from "./db";
import type { Services } from "./services";

export type Env = {
  DB: D1Database;
  FILES: KVNamespace;
  REALTIME: DurableObjectNamespace;
  JWT_ACCESS_SECRET: string;
  JWT_REFRESH_SECRET: string;
  JWT_ACCESS_TTL_SECONDS?: string;
  JWT_REFRESH_TTL_SECONDS?: string;
  FRONTEND_ORIGIN: string;
  IMPORT_TOKEN?: string;
};

export type AuthUser = { id: string; email: string; name: string; status: string };
export type OrgContext = { id: string; role: string; membershipStatus: string };

export type AppEnv = {
  Bindings: Env;
  Variables: { requestId: string; db: Db; svc: Services; user: AuthUser; org: OrgContext };
};
