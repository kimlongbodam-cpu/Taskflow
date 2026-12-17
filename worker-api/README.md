# TeamFlow API on Cloudflare Workers

The NestJS backend in `../backend` re-hosted on Workers:

| Piece | Local (Nest) | Workers |
|---|---|---|
| HTTP | Nest controllers | Hono routes in `src/routes.ts` (same paths, guards, DTO validation, envelope) |
| Business logic | `backend/src/**/*.service.ts` | **the same files**, bundled as-is |
| Database | PostgreSQL | D1 (SQLite) via `@prisma/adapter-d1` |
| Realtime | socket.io gateway | Durable Object `RealtimeHub` (`src/realtime.ts`), native WebSocket at `/realtime` |
| Attachments | local disk | Workers KV (`FILES`) |
| Reminder poller | `setInterval` (20s) | Cron trigger (every minute) |

`wrangler.jsonc` aliases `@nestjs/common`, `@nestjs/config`, `@nestjs/jwt` and `bcrypt` to small shims in `src/shims/`.

## Differences from Postgres

- D1 has no interactive transactions: `$transaction(async tx => …)` runs sequentially (`src/db.ts`). Optimistic `version` checks still apply.
- `mode: "insensitive"` is dropped; SQLite `LIKE` is case-insensitive for ASCII only (Vietnamese accented capitals are case-sensitive).
- `createMany({ skipDuplicates })` becomes row-by-row inserts that skip unique conflicts.
- New passwords are PBKDF2 (`pbkdf2$…`); old bcrypt hashes still verify.

## Commands

```bash
npm run gen:schema && npm run prisma:generate   # after changing backend/prisma/schema.prisma
npx prisma migrate diff --from-schema-datamodel <old> --to-schema-datamodel prisma/schema.prisma --script > migrations/000N_name.sql
npm run migrate:local && npm run dev            # local, uses .dev.vars (JWT_ACCESS_SECRET, JWT_REFRESH_SECRET)
npm run migrate:remote && npm run deploy        # production
```

`wr.sh` runs wrangler with a project-local login (`.wrangler-auth/`, git-ignored) for the account that hosts
`teamflow-api` / `teamflow-web` on `teamflow-app.workers.dev`.

Secrets: `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` (`./wr.sh secret put …`). Setting `IMPORT_TOKEN` enables the one-off
`POST /__import` used for the initial data load; it is deleted after use.

Frontend: `cd ../frontend && npx opennextjs-cloudflare build && npx opennextjs-cloudflare deploy`
(reads `.env.production`; deploy with the same `XDG_CONFIG_HOME`/`CLOUDFLARE_ACCOUNT_ID` as `wr.sh`).
