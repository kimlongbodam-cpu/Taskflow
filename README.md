# TeamFlow

Trang quản lý task cho team nhỏ: xem việc của mình, chia việc, checklist, không bỏ sót hạn chót.

- **Backend:** Rust (Axum + SQLx) + PostgreSQL — thư mục `backend/`
- **Frontend:** Next.js 15 + React 19 — thư mục `frontend/`

## Tính năng

| Màn hình | Có gì |
|---|---|
| **Việc của tôi** | Việc quá hạn / hôm nay / 7 ngày tới / chưa đặt hạn; bấm ✓ để đánh dấu xong; xem riêng mình hoặc cả team |
| **Tất cả task** | Kanban (kéo thả đổi trạng thái) hoặc danh sách sắp theo hạn; lọc theo người, dự án, từ khóa; ẩn task đã xong |
| **Chi tiết task** | Người làm, hạn chót, độ ưu tiên, dự án, **checklist** (tiến độ tự tính), nhãn, bình luận có `@Tên`, file đính kèm (≤ 8MB) |
| **Dự án** | Nhóm task theo dự án, tiến độ = số task xong, số task quá hạn |
| **Thành viên & cài đặt** | Mời thành viên (tạo mật khẩu tạm), đổi vai trò, khóa tài khoản |
| **Thông báo** | Chuông trên thanh trên: được giao việc, sắp đến hạn (< 24 giờ), quá hạn (nhắc mỗi ngày), được nhắc tên, bình luận mới, task chờ duyệt/đã xong |

Trạng thái task: **Cần làm → Đang làm → Chờ duyệt → Hoàn thành** (chuyển tự do).

### Phân quyền

| Hành động | Thành viên | Quản lý | Admin |
|---|:-:|:-:|:-:|
| Tạo / sửa task, checklist, bình luận, file | ✓ | ✓ | ✓ |
| Xóa task | chỉ task mình tạo | ✓ | ✓ |
| Tạo / sửa / xóa dự án | | ✓ | ✓ |
| Mời thành viên | | ✓ (không mời Admin) | ✓ |
| Đổi vai trò, khóa thành viên, sửa thông tin team | | | ✓ |

## Chạy trên máy

Cần: Rust (stable), Node.js 20+, PostgreSQL 16 (hoặc Docker).

```bash
# 1. Database
cd backend
docker compose up -d            # hoặc tự tạo DB "teamflow" user/pass teamflow

# 2. Backend (cổng 4000)
cp .env.example .env            # rồi đổi 2 JWT secret: openssl rand -hex 32
cargo run -- seed               # (tùy chọn) dữ liệu mẫu
cargo run                       # tự chạy migration khi khởi động

# 3. Frontend (cổng 3000), ở terminal khác
cd frontend
npm install
npm run dev
```

Mở http://localhost:3000. Tài khoản mẫu (sau khi seed): `an@teamflow.local` / `TeamFlow@123` (Admin);
`binh@` (Quản lý), `chi@`, `dung@` (Thành viên) — cùng mật khẩu.

Nếu API không chạy ở `http://localhost:4000/api/v1`, đặt `NEXT_PUBLIC_API_BASE_URL` trong `frontend/.env.local`.

### Kiểm tra

```bash
cd backend
cargo clippy --all-targets
# Test tích hợp chạy trên một PostgreSQL thật (DB riêng, dùng lại được):
createdb teamflow_test
TEST_DATABASE_URL=postgres://teamflow:teamflow@localhost:5432/teamflow_test cargo test

cd ../frontend
npm run typecheck && npm run lint && npm run build
```

Không có `TEST_DATABASE_URL` thì các test cần database tự bỏ qua.

## Cấu hình backend (`backend/.env`)

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `DATABASE_URL` | — | Chuỗi kết nối PostgreSQL |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | — | ≥ 32 ký tự, hai khóa khác nhau |
| `JWT_ACCESS_TTL_SECONDS` / `JWT_REFRESH_TTL_SECONDS` | 900 / 604800 | Thời hạn token |
| `PORT` | 4000 | Cổng API |
| `FRONTEND_ORIGIN` | http://localhost:3000 | Origin được phép gọi API (CORS) |
| `UPLOAD_DIR` | uploads | Nơi lưu file đính kèm |
| `REMINDER_INTERVAL_SECONDS` | 60 | Chu kỳ quét task sắp/quá hạn |

## Cấu trúc

```text
backend/
  migrations/0001_init.sql   schema (chạy tự động lúc khởi động)
  src/
    main.rs                  khởi động, `seed`, job nhắc việc
    lib.rs                   router + CORS + middleware
    auth.rs                  JWT, extractor AuthUser / OrgCtx (kiểm tra thành viên team)
    error.rs, response.rs    định dạng lỗi & phản hồi chung
    notify.rs                tạo thông báo + quét task sắp/quá hạn
    routes/                  auth, org (me/team/thành viên), projects, tasks, task_extras, notifications
  tests/api.rs               test tích hợp
frontend/src/
  app/                       route Next.js (dashboard, tasks, projects, settings, login)
  features/                  màn hình theo tính năng
  platform/                  gọi API, phiên đăng nhập, thông báo (polling 30 giây)
  shell/                     khung app + state dùng chung
```

## API

Tiền tố `/api/v1`. Gửi `Authorization: Bearer <accessToken>`; các route theo team cần thêm `X-Organization-Id`.

Thành công: `{ "data": ..., "meta": { "requestId": "..." } }`
Lỗi: `{ "error": { "code", "message", "details?" }, "meta": { "requestId" } }` — `requestId` cũng có trong header `X-Request-Id`.

| Nhóm | Route |
|---|---|
| Đăng nhập | `POST /auth/login`, `/auth/refresh`, `/auth/logout` |
| Tài khoản & team | `GET /me`, `GET /organizations`, `GET/PATCH /organization` |
| Thành viên | `GET/POST /members`, `PATCH /members/{userId}` |
| Dự án | `GET/POST /projects`, `GET/PATCH/DELETE /projects/{id}` |
| Task | `GET /tasks?status=&projectId=&assigneeId=&mine=true&search=`, `POST /tasks`, `GET/PATCH/DELETE /tasks/{id}` (PATCH cần `version`) |
| Checklist | `POST /tasks/{id}/checklist`, `PATCH/DELETE /tasks/{id}/checklist/{itemId}` |
| Nhãn | `GET/POST /tasks/meta/labels`, `POST /tasks/{id}/labels` |
| Bình luận | `GET/POST /tasks/{id}/comments` |
| File | `GET/POST /tasks/{id}/attachments`, `DELETE /tasks/{id}/attachments/{aid}`, `GET /tasks/attachments/{aid}/download` |
| Thông báo | `GET /notifications`, `POST /notifications/{id}/read`, `POST /notifications/read-all` |
| Sức khỏe | `GET /health` |

Mã lỗi thường gặp: `VALIDATION_ERROR`, `UNAUTHENTICATED`, `INVALID_CREDENTIALS`, `RATE_LIMITED` (sai mật khẩu 10 lần/15 phút),
`REFRESH_TOKEN_REVOKED`, `ORGANIZATION_REQUIRED`, `ORGANIZATION_ACCESS_DENIED`, `ROLE_REQUIRED`, `TASK_NOT_FOUND`,
`TASK_VERSION_CONFLICT` (người khác vừa sửa — tải lại), `INVALID_ASSIGNEE`, `INVALID_PROJECT`, `LAST_ADMIN`, `MEMBER_EXISTS`,
`FILE_TOO_LARGE`, `INTERNAL_ERROR`.

### Bảo mật đã có

- Mật khẩu băm bcrypt; refresh token lưu dạng SHA-256, đổi mới sau mỗi lần dùng; dùng lại token cũ ⇒ thu hồi mọi phiên của tài khoản đó.
- Giới hạn đăng nhập sai; mọi truy vấn lọc theo team; người ngoài team nhận 403/404.
- File tải lên lưu bằng tên ngẫu nhiên; khi tải về luôn là `attachment`, loại nguy hiểm (HTML, SVG…) trả về `application/octet-stream`.
- Mời một email đã có tài khoản không đổi được tên của người đó.

Còn nên làm khi đưa lên mạng thật: chạy sau HTTPS, sao lưu PostgreSQL và thư mục `uploads/`, bắt đổi mật khẩu tạm ở lần đăng nhập đầu.
