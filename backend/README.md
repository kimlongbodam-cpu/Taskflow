# TeamFlow Backend

NestJS modular monolith cho TeamFlow AI.

## Cấu trúc module

```text
src/
  common/       # guards, decorators, filters
  platform/     # kernel: auth, database, health, organizations
  modules/      # features: tasks (+ projects/chat sau này)
```

Xem `docs/ARCHITECTURE.md` (repo root) về quy ước super-app.

## Vertical slice hiện tại

- JWT authentication và refresh token.
- Organization context qua `X-Organization-Id`.
- Membership/RBAC đa tổ chức.
- Task CRUD, assignee và status transition.
- Audit log, transactional outbox và create idempotency.
- PostgreSQL schema bằng Prisma.

## Chạy local

```powershell
Copy-Item .env.example .env
npm.cmd install --ignore-scripts
npm.cmd run prisma:generate
npm.cmd run prisma:migrate -- --name init
npm.cmd run prisma:seed
npm.cmd run start:dev
```

API chạy mặc định tại `http://localhost:4000/api/v1`.
