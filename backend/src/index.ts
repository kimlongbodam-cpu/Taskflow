import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { requireOrg, requireUser } from "./auth";
import { config } from "./config";
import type { AppEnv, Env } from "./env";
import { AppError, errorResponse, ok } from "./http";
import { cleanup, runReminders } from "./notify";
import { apiKeyRoutes } from "./routes/api-keys";
import { authRoutes } from "./routes/auth";
import { importRoutes } from "./routes/import";
import { notificationRoutes } from "./routes/notifications";
import { meRoutes, orgRoutes } from "./routes/org";
import { projectRoutes } from "./routes/projects";
import { taskExtraRoutes } from "./routes/task-extras";
import { taskRoutes } from "./routes/tasks";

const REQUEST_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

const api = new Hono<AppEnv>();

api.get("/health", async (c) => {
  await c.env.DB.prepare("SELECT 1").first();
  return ok(c, { status: "ok", service: "teamflow-api", timestamp: new Date().toISOString() });
});
api.route("/", authRoutes);

const authed = requireUser(config);
for (const path of ["/me", "/organizations"]) api.use(path, authed);
for (const base of ["/organization", "/members", "/projects", "/tasks", "/notifications", "/import", "/api-keys"]) {
  api.use(base, authed, requireOrg);
  api.use(`${base}/*`, authed, requireOrg);
}
api.route("/", meRoutes);
api.route("/", orgRoutes);
api.route("/", projectRoutes);
api.route("/", taskExtraRoutes);
api.route("/", taskRoutes);
api.route("/", notificationRoutes);
api.route("/", importRoutes);
api.route("/", apiKeyRoutes);

export const app = new Hono<AppEnv>();

// Accepts a well-formed X-Request-Id from the client or generates one, and echoes it.
app.use("*", async (c, next) => {
  const incoming = c.req.header("x-request-id")?.trim();
  const id = incoming && REQUEST_ID_RE.test(incoming) ? incoming : crypto.randomUUID();
  c.set("requestId", id);
  await next();
  c.res.headers.set("x-request-id", id);
});

// Only needed when the frontend runs on another origin (local `next dev`).
app.use(
  "*",
  cors({
    origin: (origin, c) => {
      const allowed = (c.env as Env).FRONTEND_ORIGIN?.trim();
      return allowed && origin === allowed ? origin : null;
    },
    allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Authorization", "Content-Type", "Accept", "X-Organization-Id", "X-Request-Id", "X-Api-Key", "Idempotency-Key"],
    exposeHeaders: ["X-Request-Id", "Content-Disposition"],
    credentials: true,
  }),
);

app.use(
  "*",
  bodyLimit({
    maxSize: 10 * 1024 * 1024,
    onError: () => {
      throw new AppError(413, "PAYLOAD_TOO_LARGE", "Dữ liệu gửi lên quá lớn");
    },
  }),
);

app.route("/api/v1", api);

app.notFound((c) => errorResponse(c, AppError.notFound("RESOURCE_NOT_FOUND", "Đường dẫn không tồn tại")));

app.onError((err, c) => {
  const requestId = c.get("requestId");
  if (err instanceof AppError) {
    if (err.status >= 500) console.error(`[${requestId}] ${err.code}: ${err.message}`);
    return errorResponse(c, err);
  }
  if (err instanceof HTTPException && err.status < 500) {
    return errorResponse(c, new AppError(err.status as 400, "BAD_REQUEST", err.message || "Yêu cầu không hợp lệ"));
  }
  console.error(`[${requestId}] internal error:`, err);
  return errorResponse(c, AppError.internal());
});

export default {
  fetch: app.fetch,
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      (async () => {
        const created = await runReminders(env.DB);
        if (created > 0) console.log(`reminder job created ${created} notification(s)`);
        await cleanup(env.DB);
      })(),
    );
  },
} satisfies ExportedHandler<Env>;
