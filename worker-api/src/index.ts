// Must load before any DTO: class-transformer's @Type() calls Reflect.getMetadata at decoration time.
import "reflect-metadata";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { getDb } from "./db";
import { buildServices } from "./services";
import { api } from "./routes";
import { errorResponse, resolveOrganization, verifyAccessToken } from "./http";
import type { AppEnv, Env } from "./types";

export { RealtimeHub } from "./realtime";

const app = new Hono<AppEnv>();

app.use(async (c, next) => {
  const requestId = c.req.header("X-Request-Id")?.trim().slice(0, 128) || crypto.randomUUID();
  c.set("requestId", requestId);
  if (c.req.method !== "OPTIONS") {
    c.set("db", getDb(c.env.DB));
    c.set("svc", buildServices(c.get("db"), c.env, (p) => c.executionCtx.waitUntil(p)));
  }
  await next();
  c.header("X-Request-Id", requestId);
});

app.use(
  "/api/*",
  cors({
    origin: (origin, c) => {
      const allowed = (c.env.FRONTEND_ORIGIN ?? "").split(",").map((s: string) => s.trim());
      return allowed.includes(origin) ? origin : null;
    },
    credentials: true,
    allowHeaders: ["Authorization", "Content-Type", "X-Organization-Id", "Idempotency-Key", "X-Request-Id"],
    allowMethods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    exposeHeaders: ["X-Request-Id", "Content-Disposition"],
    maxAge: 600,
  }),
);

app.get("/", (c) => c.json({ service: "teamflow-api", api: "/api/v1/health" }));

// Realtime: native WebSocket, authenticated like the old socket.io handshake.
app.get("/realtime", async (c) => {
  if (c.req.header("Upgrade")?.toLowerCase() !== "websocket") return c.text("Expected WebSocket", 426);
  const token = c.req.query("token") ?? "";
  const organizationId = c.req.query("organizationId") ?? "";
  const user = await verifyAccessToken(c, token);
  const org = await resolveOrganization(c, organizationId, user.id);
  const stub = c.env.REALTIME.get(c.env.REALTIME.idFromName(org.id));
  const headers = new Headers(c.req.raw.headers);
  headers.set("x-user-id", user.id);
  headers.set("x-org-id", org.id);
  return stub.fetch(new Request("https://hub/connect", { headers }));
});

app.route("/api/v1", api);

// One-off data import used during migration; disabled unless IMPORT_TOKEN is set.
app.post("/__import", async (c) => {
  if (!c.env.IMPORT_TOKEN || c.req.header("x-import-token") !== c.env.IMPORT_TOKEN) return c.text("forbidden", 403);
  const { model, dateFields, rows } = await c.req.json<{ model: string; dateFields: string[]; rows: Record<string, unknown>[] }>();
  for (const r of rows) for (const f of dateFields) if (typeof r[f] === "string") r[f] = new Date(r[f] as string);
  try {
    const delegate = (c.get("db") as unknown as Record<string, { createMany(x: unknown): Promise<{ count: number }> }>)[model];
    return c.json({ model, count: (await delegate.createMany({ data: rows })).count });
  } catch (e) {
    return c.json({ model, error: String(e).slice(0, 1500) }, 500);
  }
});

app.notFound((c) =>
  c.json({ error: { code: "RESOURCE_NOT_FOUND", message: `Cannot ${c.req.method} ${new URL(c.req.url).pathname}` }, meta: { requestId: c.get("requestId") } }, 404),
);
app.onError(errorResponse);

export default {
  /**
   * Keep every request alive until it finishes, even if the client disconnects. Prisma loads its
   * WASM engine once per isolate behind a shared promise; if the request that started the load is
   * cancelled midway, that promise can never settle and every later request in the isolate fails
   * ("promise was created by a request that has since ended").
   */
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const res = Promise.resolve(app.fetch(request, env, ctx));
    ctx.waitUntil(res.then(() => undefined, () => undefined));
    return res;
  },
  // Replaces the 20s setInterval poller in RemindersService.
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    const svc = buildServices(getDb(env.DB), env, (p) => ctx.waitUntil(p));
    ctx.waitUntil(svc.reminders.processDueReminders().catch((e) => console.error("[cron] reminders failed", e)));
  },
} satisfies ExportedHandler<Env>;
