# TeamFlow — Architecture skeleton (modular monolith)

> Mục tiêu: mỗi domain là feature module có thể bật/ghép vào super-app shell, không rewrite sang microservices.

## Backend (`backend/src`)

```text
src/
  common/                 # Nest plumbing: decorators, guards, filters, middleware
  platform/               # Kernel dùng chung mọi product
    auth/
    database/
    health/
    organizations/
    platform.module.ts
  modules/                # Feature modules (business)
    tasks/
    # projects/  (sau)
    # chat/      (sau)
  app.module.ts           # imports PlatformModule + feature modules
  main.ts
```

### Quy ước

| Lớp | Được làm | Không được làm |
|---|---|---|
| `platform/*` | Auth, tenant, membership, DB, health | Business task/project/chat |
| `modules/*` | Domain feature, controller, service, domain rules, events | Import service nội bộ của feature khác |
| `common/*` | Guard/decorator/filter dùng chung | Logic nghiệp vụ |

Cross-feature: public facade của module **hoặc** outbox domain event (`task.created`, …).

Thêm feature mới:

1. Tạo `src/modules/<name>/`
2. Export `<Name>Module`
3. Import vào `AppModule`
4. (Tuỳ chọn) emit outbox event; không gọi service module khác trực tiếp

## Frontend (`frontend/src`)

```text
src/
  app/
    layout.tsx
    page.tsx                 # redirect → /dashboard
    (app)/
      layout.tsx             # AppShell + WorkspaceProvider
      dashboard/page.tsx
      tasks/page.tsx
      …
  modules.manifest.ts        # Đăng ký module: id, route, nav, enabled
  shell/                     # Sidebar, topbar, toast, create-task modal
  platform/                  # api-client, types, mock-data (shared kernel FE)
  shared/components/         # Icon, UI primitives
  features/<id>/             # Màn hình + logic UI theo feature
```

### Quy ước

- Shell **không** hardcode danh sách màn — đọc `modules.manifest.ts`.
- Feature chỉ export screen/component; page route mỏng trong `app/(app)/…`.
- Shared state MVP: `WorkspaceProvider` (tasks, toast, modal). Sau này thay bằng TanStack Query + server state.
- Bật/tắt module: `enabled` trong manifest (và sau này theo tenant plan).

Thêm feature FE:

1. `features/<id>/…`
2. Entry trong `modules.manifest.ts`
3. `app/(app)/<route>/page.tsx` render screen

## Ranh giới super-app

```text
Shell (nav + layout + auth gate)
  └── enabled modules from manifest
        └── each feature talks to /api/v1 via platform/api
Platform kernel (auth, org, rbac, audit, outbox)
```

## Errors, requestId, debug

- Envelope lỗi: `{ error: { code, message, details? }, meta: { requestId } }` + header `X-Request-Id`.
- Catalog code: `backend/src/common/errors/error-codes.ts`, docs [ERROR_CODES.md](./ERROR_CODES.md).
- Throw chuẩn: `ApiException` (`common/errors/api-exception.ts`) hoặc Nest `HttpException` body `{ code, message }`.
- Filter log: `METHOD path status=… code=… requestId=…` (4xx warn, 5xx error).
- FE: `formatApiError` / `logApiError` (`frontend/src/platform/api/format-api-error.ts`); client gửi `X-Request-Id`.
- Checklist vận hành/debug: [DEBUG.md](./DEBUG.md).
