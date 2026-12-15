# TeamFlow

Trang quản lý task cho team nhỏ: xem việc của mình, chia việc, checklist, không bỏ sót hạn chót.
Chạy **miễn phí** trên Cloudflare: một Worker phục vụ cả giao diện lẫn API.

- **Backend:** Cloudflare Workers (TypeScript + Hono) + **D1** (SQLite) + **R2** (file đính kèm) + Cron Trigger (nhắc hạn) — thư mục `backend/`
- **Frontend:** Next.js 15 + React 19, build tĩnh (`output: "export"`) — thư mục `frontend/`

## Tính năng

| Màn hình | Có gì |
|---|---|
| **Việc của tôi** | Việc quá hạn / hôm nay / 7 ngày tới / chưa đặt hạn; bấm ✓ để đánh dấu xong; xem riêng mình hoặc cả team |
| **Tất cả task** | Kanban (kéo thả đổi trạng thái) hoặc danh sách sắp theo hạn; lọc theo người, dự án, từ khóa; ẩn task đã xong |
| **Chi tiết task** | Người làm, hạn chót, độ ưu tiên, dự án, **checklist** (tiến độ tự tính), nhãn, bình luận có `@Tên`, file đính kèm (≤ 8MB) |
| **Dự án** | Nhóm task theo dự án, tiến độ = số task xong, số task quá hạn |
| **Thành viên & cài đặt** | Mời thành viên (tạo mật khẩu tạm), đổi vai trò, khóa tài khoản; Admin tạo **API key** để hệ thống khác đẩy task vào |
| **Thông báo** | Chuông trên thanh trên: được giao việc, sắp đến hạn (< 24 giờ), quá hạn (nhắc mỗi ngày), được nhắc tên, bình luận mới, task chờ duyệt/đã xong |

Trạng thái task: **Cần làm → Đang làm → Chờ duyệt → Hoàn thành** (chuyển tự do).

### Phân quyền

| Hành động | Thành viên | Quản lý | Admin |
|---|:-:|:-:|:-:|
| Tạo / sửa task, checklist, bình luận, file | ✓ | ✓ | ✓ |
| Xóa task | chỉ task mình tạo | ✓ | ✓ |
| Tạo / sửa / xóa dự án | | ✓ | ✓ |
| Mời thành viên | | ✓ (không mời Admin) | ✓ |
| Đổi vai trò, khóa thành viên, sửa thông tin team, tạo/thu hồi API key | | | ✓ |

## Chạy trên máy

Cần Node.js 20+. Không cần cài database: `wrangler dev` giả lập D1 và R2 ngay trên máy.

```bash
cd frontend && npm install && npm run build      # tạo frontend/out (Worker phục vụ thư mục này)
cd ../backend && npm install
cp .dev.vars.example .dev.vars                   # rồi thay 2 JWT secret bằng chuỗi ngẫu nhiên
npm run db:migrate:local                         # tạo bảng trong D1 cục bộ
npm run seed                                     # (tùy chọn) dữ liệu mẫu
npm run dev                                      # http://localhost:8787 — cả app lẫn API
```

Tài khoản mẫu (sau khi seed): `an@teamflow.local` / `TeamFlow@123` (Admin);
`binh@` (Quản lý), `chi@`, `dung@` (Thành viên) — cùng mật khẩu.

Khi sửa giao diện, chạy thêm `npm run dev` trong `frontend/` (http://localhost:3000, tự tải lại khi sửa code);
nó gọi API ở `http://localhost:8787` theo `frontend/.env.development`.

Job nhắc hạn chạy theo lịch (10 phút/lần) trên Cloudflare. Trên máy, chạy `npx wrangler dev --test-scheduled`
rồi mở `http://localhost:8787/cdn-cgi/handler/scheduled` để chạy một lượt.

### Kiểm tra

```bash
cd backend
npm run typecheck
npm test                 # test tích hợp chạy trong runtime Workers thật (Miniflare) với D1 + R2 cục bộ

cd ../frontend
npm run typecheck && npm run lint && npm run build
```

## Deploy lên Cloudflare (miễn phí)

Gói Workers Free đủ cho team nhỏ: 100.000 request/ngày cho API (file giao diện không tính),
D1 5 triệu dòng đọc / 100.000 dòng ghi mỗi ngày, R2 10 GB. App không “ngủ”, không có cold start.

1. Tạo tài khoản tại dash.cloudflare.com (gói Free).
2. Đăng nhập wrangler và tạo database:
   ```bash
   cd backend
   npx wrangler login
   npx wrangler d1 create teamflow
   ```
   Chép `database_id` vừa in ra vào `backend/wrangler.jsonc` (thay `00000000-…`).
3. File đính kèm (tùy chọn): `npx wrangler r2 bucket create teamflow-files`.
   Nếu không muốn dùng R2 (ví dụ Cloudflare đòi thêm phương thức thanh toán để bật R2), xóa khối `r2_buckets`
   trong `wrangler.jsonc` — app vẫn chạy, chỉ tắt phần đính kèm file.
4. Tạo 2 khóa bí mật (mỗi lệnh sẽ hỏi giá trị; dán một chuỗi ngẫu nhiên khác nhau, ví dụ từ
   `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`):
   ```bash
   npx wrangler secret put JWT_ACCESS_SECRET
   npx wrangler secret put JWT_REFRESH_SECRET
   ```
5. Tạo bảng và deploy:
   ```bash
   npm run db:migrate:remote
   npm run deploy            # build frontend rồi đưa lên https://teamflow.<tên-tài-khoản>.workers.dev
   ```
6. Tạo team và tài khoản Admin đầu tiên (in ra mật khẩu đăng nhập lần đầu):
   ```bash
   npm run create-admin -- --email ban@congty.vn --name "Tên bạn" --team "Tên team" --remote
   ```
   Sau đó Admin mời các thành viên khác trong màn hình **Thành viên & cài đặt**.

Cập nhật về sau: `npm run db:migrate:remote` (nếu có migration mới) rồi `npm run deploy`.
Không chạy `npm run seed -- --remote` trên bản thật: dữ liệu mẫu dùng mật khẩu công khai.

## Cấu hình

| Biến | Đặt ở | Mặc định | Ý nghĩa |
|---|---|---|---|
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | `wrangler secret put` / `.dev.vars` | — | ≥ 32 ký tự, hai khóa khác nhau |
| `JWT_ACCESS_TTL_SECONDS` / `JWT_REFRESH_TTL_SECONDS` | `vars` trong `wrangler.jsonc` | 900 / 604800 | Thời hạn token |
| `FRONTEND_ORIGIN` | `vars` / `.dev.vars` | (trống) | Chỉ cần khi giao diện chạy ở origin khác (vd. `next dev`), để bật CORS |
| `DB` | `d1_databases` | — | Database D1 |
| `FILES` | `r2_buckets` | (tùy chọn) | Nơi lưu file đính kèm; bỏ đi thì tắt đính kèm |
| lịch nhắc hạn | `triggers.crons` | `*/10 * * * *` | Chu kỳ quét task sắp / quá hạn |

## Cấu trúc

```text
backend/
  wrangler.jsonc             cấu hình Worker: file tĩnh, D1, R2, cron
  migrations/                schema D1 (0001 khởi tạo, 0002 API key + externalId)
  src/
    index.ts                 app Hono: middleware, gắn route, xử lý lỗi, handler cron
    auth.ts                  mật khẩu (PBKDF2), JWT, middleware đăng nhập / thành viên team
    http.ts                  định dạng phản hồi + lỗi, kiểm tra dữ liệu đầu vào
    notify.ts                tạo thông báo, quét task sắp/quá hạn, dọn dữ liệu cũ
    tasks-common.ts          truy vấn + định dạng task dùng chung
    routes/                  auth, org (me/team/thành viên), projects, tasks, task-extras, notifications,
                             api-keys, import (đẩy task hàng loạt)
  scripts/                   seed dữ liệu mẫu, create-admin
  test/                      test tích hợp (api.test.ts, import.test.ts)
frontend/src/
  app/                       route Next.js (dashboard, tasks, projects, projects/detail?id=, settings, login)
  features/                  màn hình theo tính năng
  platform/                  gọi API, phiên đăng nhập, thông báo (polling 30 giây)
  shell/                     khung app + state dùng chung
```

## API

Tiền tố `/api/v1`. Gửi `Authorization: Bearer <accessToken>`; các route theo team cần thêm `X-Organization-Id`.
Hệ thống khác thì dùng API key thay cho đăng nhập — xem [Đẩy dữ liệu qua API](#đẩy-dữ-liệu-qua-api).

Thành công: `{ "data": ..., "meta": { "requestId": "..." } }`
Lỗi: `{ "error": { "code", "message", "details?" }, "meta": { "requestId" } }` — `requestId` cũng có trong header `X-Request-Id`.

| Nhóm | Route |
|---|---|
| Đăng nhập | `POST /auth/login`, `/auth/refresh`, `/auth/logout` |
| Tài khoản & team | `GET /me`, `GET /organizations`, `GET/PATCH /organization` |
| Thành viên | `GET/POST /members`, `PATCH /members/{userId}` |
| Dự án | `GET/POST /projects`, `GET/PATCH/DELETE /projects/{id}` |
| Task | `GET /tasks?status=&projectId=&assigneeId=&mine=true&search=&externalId=`, `POST /tasks`, `GET/PATCH/DELETE /tasks/{id}` (PATCH cần `version`) |
| Checklist | `POST /tasks/{id}/checklist`, `PATCH/DELETE /tasks/{id}/checklist/{itemId}` |
| Nhãn | `GET/POST /tasks/meta/labels`, `POST /tasks/{id}/labels` |
| Bình luận | `GET/POST /tasks/{id}/comments` |
| File | `GET/POST /tasks/{id}/attachments`, `DELETE /tasks/{id}/attachments/{aid}`, `GET /tasks/attachments/{aid}/download` |
| Thông báo | `GET /notifications`, `POST /notifications/{id}/read`, `POST /notifications/read-all` |
| Import | `POST /import/tasks` |
| API key (Admin, đăng nhập bằng tài khoản) | `GET/POST /api-keys`, `DELETE /api-keys/{id}` |
| Sức khỏe | `GET /health` |

Mã lỗi thường gặp: `VALIDATION_ERROR`, `UNAUTHENTICATED`, `INVALID_CREDENTIALS`, `RATE_LIMITED` (sai mật khẩu 10 lần/15 phút),
`REFRESH_TOKEN_REVOKED`, `ORGANIZATION_REQUIRED`, `ORGANIZATION_ACCESS_DENIED`, `ROLE_REQUIRED`, `TASK_NOT_FOUND`,
`TASK_VERSION_CONFLICT` (người khác vừa sửa — tải lại), `INVALID_ASSIGNEE`, `INVALID_PROJECT`, `LAST_ADMIN`, `MEMBER_EXISTS`,
`FILE_TOO_LARGE`, `ATTACHMENTS_DISABLED`, `INVALID_API_KEY`, `API_KEY_NOT_ALLOWED`, `API_KEY_LIMIT`, `API_KEY_NOT_FOUND`,
`IMPORT_INVALID`, `INTERNAL_ERROR`.

### Đẩy dữ liệu qua API

Dùng khi muốn đưa task từ chỗ khác vào (Google Sheet, Excel, Jira, script nội bộ, n8n/Zapier…).

**1. Tạo API key.** Admin vào **Thành viên & cài đặt → API key**, đặt tên rồi bấm **Tạo key**. Key dạng `tfk_…`
chỉ hiện **một lần** — chép và cất ở chỗ an toàn (biến môi trường, secret của n8n…). Server chỉ lưu SHA-256 của key.

- Key gắn với một team và mang quyền của Admin đã tạo nó; không cần gửi `X-Organization-Id`.
- Gửi key bằng header `X-Api-Key: tfk_…` (hoặc `Authorization: Bearer tfk_…`).
- Key dùng được cho mọi API về dự án, task, checklist, nhãn, bình luận, thông báo; **không** dùng được để quản lý
  thành viên, sửa thông tin team hay tạo key khác (`API_KEY_NOT_ALLOWED`).
- Key hết hiệu lực khi bị thu hồi, hoặc khi người tạo bị khóa / không còn trong team. Tối đa 20 key đang dùng mỗi team.

**2. Đẩy task hàng loạt** — `POST /api/v1/import/tasks`, tối đa 100 task mỗi lần:

```bash
curl -X POST https://teamflow.<tên-tài-khoản>.workers.dev/api/v1/import/tasks \
  -H "X-Api-Key: $TEAMFLOW_KEY" -H "Content-Type: application/json" \
  -d '{
    "createMissingProjects": true,
    "tasks": [
      {
        "externalId": "sheet-row-12",
        "title": "Gửi báo giá cho khách A",
        "description": "Theo email ngày 10/12",
        "status": "NEW",
        "priority": "P2",
        "dueAt": "2026-12-20T10:00:00+07:00",
        "project": "Kinh doanh",
        "assignees": ["chi@congty.vn"],
        "labels": ["Khách hàng"],
        "checklist": ["Lấy giá từ kho", { "title": "Sếp duyệt", "done": false }]
      }
    ]
  }'
```

| Trường | Ý nghĩa |
|---|---|
| `title` | Bắt buộc, ≤ 300 ký tự |
| `externalId` | Mã của task bên hệ thống nguồn (≤ 200 ký tự). Gửi lại cùng mã ⇒ **cập nhật** task cũ, không tạo trùng — script đồng bộ cứ việc đẩy lại toàn bộ |
| `status` | `NEW` · `DOING` · `REVIEW` · `DONE` (mặc định `NEW`) |
| `priority` | `P1` (gấp nhất) … `P4` (mặc định `P3`) |
| `dueAt` | Thời điểm ISO 8601; `null` để xóa hạn |
| `project` | Tên dự án (không phân biệt hoa thường); `null` để bỏ khỏi dự án |
| `assignees` | Email thành viên đang hoạt động trong team (≤ 20). Người mới được giao sẽ nhận thông báo |
| `labels` | Tên nhãn (≤ 20); nhãn chưa có sẽ được tạo, trừ khi gửi `"createMissingLabels": false` |
| `checklist` | ≤ 50 mục, mỗi mục là chuỗi hoặc `{ "title", "done" }` |
| `createMissingProjects` | (cấp request) `true` để tạo dự án chưa có — chỉ Quản lý/Admin; mặc định báo lỗi |

Khi cập nhật theo `externalId`, trường nào **không gửi** thì giữ nguyên. `assignees` và `labels` được thay bằng danh sách
mới; `checklist` được **gộp theo tiêu đề**: mục đã có thì cập nhật `done` (nếu gửi), mục mới thêm vào cuối, mục người
dùng tự thêm trong app không bị xóa.

Kết quả:

```json
{ "data": { "created": 1, "updated": 0, "unchanged": 0, "createdProjects": ["Kinh doanh"], "createdLabels": [],
  "items": [{ "index": 0, "externalId": "sheet-row-12", "id": "…", "number": 42, "action": "created" }] } }
```

**Tất cả hoặc không gì cả:** nếu có task sai (thiếu tiêu đề, email không thuộc team, dự án chưa có…), API trả 400
`IMPORT_INVALID` kèm danh sách lỗi `details: [{ "index", "externalId", "message" }]` và không lưu task nào — sửa rồi gửi lại.

Lấy lại task theo mã nguồn: `GET /api/v1/tasks?externalId=sheet-row-12`.

### Bảo mật đã có

- Mật khẩu băm PBKDF2-SHA256 (Web Crypto; số vòng lưu trong từng hash để có thể tăng sau). Refresh token lưu dạng SHA-256,
  đổi mới sau mỗi lần dùng; dùng lại token cũ ⇒ thu hồi mọi phiên của tài khoản đó.
- Giới hạn đăng nhập sai (lưu trong D1); mọi truy vấn lọc theo team; người ngoài team nhận 403/404.
- File tải lên lưu trong R2 bằng khóa ngẫu nhiên; khi tải về luôn là `attachment`, loại nguy hiểm (HTML, SVG…) trả về `application/octet-stream`.
- Mời một email đã có tài khoản không đổi được tên của người đó.
- API key sinh ngẫu nhiên 40 ký tự, chỉ lưu SHA-256; thu hồi có hiệu lực ngay; key không thể tự tạo key hay đổi quyền.
- Giao diện và API cùng một domain HTTPS của Cloudflare, nên mặc định không mở CORS.

Giới hạn cần biết của gói Free: mỗi request chỉ được ~10 ms CPU, nên PBKDF2 dùng 30.000 vòng (thấp hơn khuyến nghị
cho máy chủ thường, bù lại bằng giới hạn đăng nhập sai). Nếu lên gói Workers Paid, có thể tăng `PBKDF2_ITERATIONS`
trong `backend/src/auth.ts` và `backend/scripts/lib.mjs`. Còn nên làm: bắt đổi mật khẩu tạm ở lần đăng nhập đầu.
