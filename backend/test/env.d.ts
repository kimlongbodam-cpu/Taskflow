// Types `env` in tests with this Worker's bindings (mirrors src/env.ts).
declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    FILES?: R2Bucket;
    JWT_ACCESS_SECRET: string;
    JWT_REFRESH_SECRET: string;
    FRONTEND_ORIGIN?: string;
  }
}
