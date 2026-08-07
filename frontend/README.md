# TeamFlow AI Frontend

Frontend MVP cho TeamFlow AI, xây bằng Next.js 15, React 19, TypeScript và TailwindCSS 4.

## Cấu trúc module (super-app shell)

```text
src/
  modules.manifest.ts   # Đăng ký feature (nav, route, enabled)
  shell/                # AppShell + WorkspaceProvider
  platform/             # api-client, types, mock-data
  shared/components/    # Icon, UI primitives
  features/<id>/        # Màn hình theo domain
  app/(app)/<route>/    # Thin pages wire shell ↔ feature
```

Thêm feature: folder `features/…` + entry `modules.manifest.ts` + `app/(app)/…/page.tsx`.  
Chi tiết: `docs/ARCHITECTURE.md`.

## Phạm vi hiện tại

- Application shell responsive và navigation theo manifest.
- Dashboard, Kanban, Projects, Milestone, Calendar.
- Chat mock realtime với luồng `@AI tạo task` → task nháp → duyệt.
- AI/reminder center, audit log và policy.
- Báo cáo nháp AI với luồng duyệt/gửi.
- Form tạo task và typed mock data.
- API client theo contract `/api/v1`, `X-Organization-Id` và `Idempotency-Key`.

## Chạy local

```bash
copy .env.example .env.local
npm install
npm run dev
```

Mở `http://localhost:3000` → redirect `/login` nếu chưa đăng nhập.

### Auth + Tasks (API thật)

Cần backend NestJS + PostgreSQL chạy tại `NEXT_PUBLIC_API_BASE_URL` (mặc định `http://localhost:4000/api/v1`).

Tài khoản seed:

- Email: `minh@teamflow.local`
- Password: `TeamFlow@123`

Luồng đã nối:

- Login / refresh / logout + lưu token localStorage
- `GET /me`, `GET /organizations`, `GET /members`
- Tasks: list / create (`Idempotency-Key`) / cập nhật status (Kanban drag)


## Kiểm tra

```bash
npm run typecheck
npm run lint
npm run build
```

Hiện UI dùng mock data trong `src/data/mock-data.ts`. Khi NestJS API sẵn sàng, thay state cục bộ bằng TanStack Query và các hàm trong `src/lib/api-client.ts`.
