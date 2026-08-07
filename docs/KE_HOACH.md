# TeamFlow AI — Kế hoạch Webapp Quản lý & Giao việc

> Phiên bản: 1.1 — Ngày: 04/08/2026  
> Mục tiêu: Webapp quản lý công việc, dự án và giao việc cho con người; có chat realtime, milestone, thông báo và email reminder. AI theo dõi tiến độ, nhắc việc, tạo task nháp từ lệnh trong chat và soạn báo cáo nháp để người có quyền duyệt.

---

## 1. Tổng quan sản phẩm

**TeamFlow AI** là nền tảng làm việc nhóm hợp nhất:

- Con người tạo, giao, nhận và cập nhật công việc.
- Công việc được gom theo dự án, milestone và phòng ban.
- Chat realtime hỗ trợ trao đổi 1-1, theo phòng ban và theo task.
- Hệ thống nhắc việc qua in-app và email.
- AI dùng dữ liệu được cấp quyền để theo dõi/nhắc việc, tạo task nháp từ lệnh chat và soạn báo cáo nháp có dẫn nguồn.

### Giá trị khác biệt

| Vấn đề hiện tại | TeamFlow AI giải quyết |
|---|---|
| Quên deadline, phải nhắc thủ công | Hệ thống tự theo dõi và nhắc đúng lúc, đúng người |
| Khó nhìn thấy tiến độ dự án | Task, milestone và trạng thái dự án được cập nhật tập trung |
| Thông tin nằm rải rác giữa chat, email và bảng tính | Task gắn với thảo luận, file và lịch sử hoạt động |
| Người quản lý phải kiểm tra từng người | AI cảnh báo sớm task có nguy cơ trễ và ghi nhận lịch sử nhắc |

### Phạm vi AI đã chốt

AI trong MVP là **dịch vụ theo dõi, nhắc việc và tạo nội dung nháp có kiểm soát**, không phải người nhận task hay tác nhân tự quyết.

AI được phép:

- Đọc metadata của task, deadline, tiến độ, checklist, lịch sử cập nhật và cấu hình nhắc của người nhận trong đúng tổ chức.
- Phát hiện task sắp đến hạn, quá hạn hoặc lâu chưa cập nhật.
- Đề xuất hoặc tự chọn mốc nhắc trong giới hạn do Admin cấu hình.
- Soạn nội dung nhắc phù hợp cho từng người và từng trạng thái công việc.
- Gửi nhắc qua in-app/email theo policy; ghi audit log cho mỗi quyết định và lần gửi.
- Đọc tin nhắn có lệnh `@AI tạo task` và một cửa sổ ngữ cảnh giới hạn trong channel mà người ra lệnh được phép truy cập.
- Chuyển lệnh chat thành task nháp; hiển thị đầy đủ tiêu đề, mô tả, người nhận, deadline và reminder để người có quyền duyệt/chỉnh sửa/từ chối.
- Tổng hợp dữ liệu task, dự án và milestone trong phạm vi người yêu cầu được phép xem để soạn báo cáo nháp.
- Cho phép Manager duyệt, chỉnh sửa hoặc từ chối báo cáo nháp trước khi gửi.

AI không được phép:

- Nhận task hoặc tự chọn/gợi ý người nhận.
- Tạo task có hiệu lực trực tiếp: AI chỉ tạo task nháp; task thật chỉ được tạo sau thao tác duyệt của người có quyền.
- Thay đổi người nhận, deadline, độ ưu tiên, tiến độ hay trạng thái task.
- Đóng, hủy hoặc duyệt task.
- Đọc toàn bộ chat nền hoặc phản ứng với tin nhắn không gọi đích danh `@AI`.
- Tự gửi báo cáo, phân tích để thay đổi phạm vi dự án hoặc tự điều phối nhân sự.

Nếu dịch vụ LLM không khả dụng, reminder theo luật cố định vẫn phải hoạt động; chỉ phần cá nhân hóa câu chữ/timing nâng cao được bỏ qua.

---

## 2. Đối tượng và vai trò

| Vai trò | Mô tả | Quyền chính |
|---|---|---|
| **Admin** | Quản trị một tổ chức | Quản lý thành viên, phòng ban, cấu hình reminder, phân quyền và tích hợp |
| **Manager** | Trưởng/phó phòng hoặc quản lý dự án | Tạo và giao việc trong phạm vi quản lý, quản lý dự án/milestone, xem báo cáo tiến độ |
| **Member** | Nhân viên | Nhận, làm và cập nhật task; chat; cấu hình và nhận nhắc việc cá nhân |

Các AI Service là service account nội bộ, không phải vai trò đăng nhập và không xuất hiện trong danh sách người nhận task.

---

## 3. Phân rã tính năng

### 3.1 Dashboard

- 4 KPI: việc hôm nay, sắp đến hạn, quá hạn, chưa cập nhật.
- Timeline deadline 7 ngày tới.
- Panel theo dõi: task có nguy cơ trễ, task lâu chưa cập nhật, lịch sử nhắc gần nhất.
- Activity feed: tạo task, thay đổi trạng thái, bình luận, reminder đã gửi.

### 3.2 Quản lý công việc

- 3 chế độ xem: Kanban, List và Calendar.
- Thuộc tính task: tiêu đề, mô tả, người giao, một hoặc nhiều người nhận, deadline, ưu tiên P1–P4, nhãn, file, checklist và phần trăm tiến độ.
- Trạng thái: `Mới → Đang làm → Chờ duyệt → Hoàn thành`, cùng trạng thái `Tạm dừng`.
- Bình luận theo task, @mention người dùng và lịch sử thay đổi.
- Tạo task nhanh trong tối đa 3 thao tác chính; hỗ trợ phím tắt `C`.

### 3.3 Quản lý dự án và milestone

- Gom task theo dự án; theo dõi tiến độ, số ngày còn lại và workload.
- CRUD dự án và milestone.
- Chi tiết dự án: tiến độ thực tế so với kế hoạch, task quá hạn, timeline milestone và workload thành viên.
- Trạng thái sức khỏe: `Đúng tiến độ`, `Rủi ro`, `Trễ`; tính theo rule xác định, không để AI tự thay đổi.
- Kanban và báo cáo có thể lọc theo dự án.

### 3.4 Giao việc

- Form một màn hình: chọn tổ chức/phòng ban, dự án, người nhận, deadline và ưu tiên.
- Manager chỉ được giao việc trong phạm vi phòng ban/dự án được cấp quyền.
- Người nhận task chỉ có thể là thành viên con người đang hoạt động trong cùng tổ chức.
- Gửi in-app notification ngay khi task được giao hoặc thay đổi người nhận.

### 3.5 Reminder và theo dõi

- Kênh MVP: in-app và email.
- Luật mặc định: trước deadline 24 giờ, trước deadline 1 giờ và khi quá hạn.
- Escalate cho Manager khi quá hạn 24 giờ nếu policy của tổ chức bật.
- AI có thể nhắc sớm hơn trong giới hạn policy dựa trên lịch sử cập nhật và phản hồi của từng người.
- Người dùng được bật/tắt email, chọn múi giờ và đổi mốc nhắc của task.
- Admin cấu hình giới hạn tần suất, quiet hours và kênh được phép.

### 3.6 Chat realtime

- Chat 1-1.
- Kênh phòng ban tự tạo và kênh tùy chỉnh.
- Thread thảo luận gắn với task.
- Gửi file/ảnh, reaction, ghim tin và tìm kiếm toàn văn có thể triển khai tăng dần; MVP bắt buộc tin nhắn văn bản, thread và trạng thái đã đọc.
- Hỗ trợ lệnh `@AI tạo task ...`; AI trả về task nháp ngay trong chat để người có quyền duyệt/chỉnh sửa/từ chối.
- AI chỉ đọc tin nhắn gọi `@AI` và tối đa 20 tin nhắn trước đó trong cùng thread/channel khi người dùng xác nhận dùng ngữ cảnh.

### 3.7 Trung tâm theo dõi và reminder

- Cấu hình policy nhắc theo tổ chức.
- Cấu hình cá nhân: múi giờ, quiet hours, email opt-in và mốc nhắc.
- Nhật ký quyết định theo dõi: task nào bị đánh dấu rủi ro, lý do và rule/model version.
- Nhật ký gửi: người nhận, kênh, thời điểm, trạng thái, số lần thử và lỗi cuối.
- Nhật ký task/report draft do AI tạo, nguồn dữ liệu, người yêu cầu và người phê duyệt.
- Admin có thể tắt phần AI cá nhân hóa mà không làm gián đoạn reminder theo rule.

### 3.8 Báo cáo

- Tiến độ theo phòng, người và dự án.
- Tỷ lệ đúng hạn, task quá hạn và workload.
- AI soạn báo cáo nháp từ số liệu được truy vấn xác định; mỗi nhận định phải liên kết về task/project nguồn.
- Manager có thể chỉnh sửa, duyệt và gửi; AI không tự gửi hoặc thay đổi dữ liệu nguồn.

### 3.9 Cài đặt và quản trị

- Quản lý tổ chức, phòng ban, thành viên và phân quyền.
- Cấu hình email provider và reminder policy.
- Google/Outlook Calendar hai chiều nằm ngoài MVP sáu tuần.

---

## 4. Luồng theo dõi và nhắc việc

```text
Người giao việc          Task Service          Follow-up/AI Service       Người nhận
      │                       │                           │                    │
      ├─ Tạo/giao task ──────►│                           │                    │
      │                       ├─ Lưu task + outbox ──────►│                    │
      │                       │                           ├─ Đánh giá deadline │
      │                       │                           ├─ Lập lịch nhắc     │
      │                       │                           ├─ In-app/email ────►│
      │                       │◄── Ghi log kết quả gửi ───┤                    │
      │                       │                           │                    │
Người nhận cập nhật task ────►│                           │                    │
      │                       └─ Phát event đánh giá lại ►│                    │
```

Nguyên tắc:

1. Task Service là nguồn sự thật duy nhất của trạng thái công việc.
2. Follow-up/AI Service chỉ đọc dữ liệu cần thiết và tạo reminder/insight.
3. AI Draft Service chỉ tạo proposal; việc approve chạy qua Task/Report Service với RBAC, validation và idempotency như mutation của người dùng.
4. Reminder theo rule chạy độc lập với LLM.
5. Mọi lần đánh giá, tạo draft, phê duyệt và gửi đều có audit log.

---

## 5. Kiến trúc kỹ thuật đã chốt

```text
┌──────────────────────────────────────────────────────┐
│ Frontend: Next.js 15 · React · TypeScript            │
│ TailwindCSS + shadcn/ui · dnd-kit                    │
│ TanStack Query + Zustand                             │
└──────────────────────┬───────────────────────────────┘
                       │ REST + WebSocket
┌──────────────────────▼───────────────────────────────┐
│ Backend: NestJS modular monolith                     │
│ Auth/RBAC · Organization · Project · Task · Chat     │
│ Notification · Reminder · AI Draft/Report · Audit    │
│ Socket.io gateway · BullMQ workers                   │
└───────────────┬───────────────────────┬──────────────┘
                │                       │
┌───────────────▼──────────────┐  ┌─────▼─────────────┐
│ PostgreSQL                   │  │ Redis             │
│ tenant data + audit/outbox   │  │ queue + presence  │
└──────────────────────────────┘  └───────────────────┘
                │
        S3-compatible storage · Email provider · LLM API
```

| Thành phần | Lựa chọn |
|---|---|
| Frontend | Next.js 15, TypeScript, TailwindCSS, shadcn/ui |
| Backend | **NestJS**, kiến trúc modular monolith cho MVP |
| Database | PostgreSQL; có thể thêm pgvector sau khi có nhu cầu thực tế |
| Realtime | Socket.io |
| Queue | BullMQ + Redis |
| File | S3-compatible storage |
| Email | Resend hoặc Amazon SES qua adapter |
| AI | LLM API cho risk/reminder, task draft từ chat và report draft; mọi mutation quan trọng cần duyệt |
| Deploy | Docker; frontend và backend có pipeline triển khai riêng |

Supabase không còn là phương án backend chính của MVP.

---

## 6. Mô hình dữ liệu và đa tổ chức

### 6.1 Bảng chính

```text
users(id, email, name, avatar, status, created_at)
organizations(id, name, slug, timezone, status, created_at)
organization_members(org_id, user_id, role[admin|manager|member], status, joined_at)

departments(id, org_id, name, parent_id, manager_id)
department_members(org_id, department_id, user_id)

projects(id, org_id, department_id, owner_id, name, description,
         start_at, due_at, status[active|done|paused],
         health[on_track|risk|late], progress, deleted_at)
milestones(id, org_id, project_id, title, due_at, done_at, position)

tasks(id, org_id, project_id, department_id, creator_id, title, description,
      status, priority, progress, due_at, source[manual|ai_chat],
      source_message_id, created_at, updated_at, deleted_at)
task_assignees(org_id, task_id, user_id, assigned_by, assigned_at)
task_comments(id, org_id, task_id, author_id, body, created_at)
checklists(id, org_id, task_id, title, is_done, position)

channels(id, org_id, name, type[direct|department|custom|task], department_id, task_id)
channel_members(org_id, channel_id, user_id, role, last_read_message_id)
messages(id, org_id, channel_id, author_id, body, mentions, reply_to, created_at)

ai_task_drafts(id, org_id, requested_by, source_channel_id, source_message_id,
               context_message_ids, proposed_payload, status[pending|approved|rejected|expired],
               approved_by, approved_task_id, model_version, prompt_version,
               dedupe_key, created_at, decided_at)
report_drafts(id, org_id, requested_by, scope_type[organization|department|project],
              scope_id, period_start, period_end, source_snapshot,
              content, status[pending|approved|rejected|sent],
              model_version, prompt_version, approved_by, sent_at, created_at, updated_at)

reminder_policies(id, org_id, name, rules_json, quiet_hours_json, is_default)
user_reminder_preferences(org_id, user_id, timezone, email_enabled, quiet_hours_json)
reminders(id, org_id, task_id, user_id, policy_id, rule_key, remind_at,
          channel[inapp|email], status[scheduled|processing|sent|failed|cancelled],
          ai_generated, content, dedupe_key, attempt_count, last_error, sent_at)
reminder_attempts(id, org_id, reminder_id, attempt_no, provider,
                  provider_message_id, status, error_code, error_detail, created_at)
notifications(id, org_id, user_id, type, payload, dedupe_key, read_at, created_at)

follow_up_evaluations(id, org_id, task_id, user_id, risk_level, reasons,
                      rule_version, model_version, created_at)
audit_logs(id, org_id, actor_type[user|system|ai], actor_id,
           action_type, entity_type, entity_id, payload, created_at)
outbox_events(id, org_id, event_type, aggregate_type, aggregate_id,
              payload, status, created_at, published_at)
idempotency_keys(id, org_id, user_id, key, route, request_hash,
                 response_status, response_body, expires_at, created_at)
```

### 6.2 Quy tắc tenant isolation

- Mỗi bảng nghiệp vụ bắt buộc có `org_id`; bảng nối cũng lưu `org_id`.
- Mọi unique index quan trọng phải có `org_id`, ví dụ `(org_id, slug)` và `(org_id, channel_id, user_id)`.
- Dùng composite foreign key có `org_id` để không thể nối dữ liệu giữa hai tổ chức.
- JWT chứa `user_id`; tổ chức hiện tại được truyền qua `X-Organization-Id`.
- Guard của NestJS xác minh membership đang hoạt động trước khi controller/service chạy.
- Repository luôn yêu cầu `orgId`; không cung cấp hàm truy vấn nghiệp vụ không có tenant scope.
- PostgreSQL Row-Level Security được dùng như lớp phòng thủ thứ hai. Mỗi transaction đặt tenant context bằng `SET LOCAL`.
- WebSocket handshake xác minh membership; room luôn có dạng `org:{orgId}:...`.
- BullMQ job bắt buộc chứa `orgId`, nhưng worker phải xác minh lại resource thuộc đúng tổ chức.
- AI chat context chỉ gồm message ID thuộc cùng `org_id` và channel mà người yêu cầu đang là thành viên.
- Report draft chỉ được truy vấn scope mà người yêu cầu có quyền xem; snapshot nguồn lưu ID/version, không sao chép dữ liệu tenant khác.
- Audit log không cho người dùng sửa hoặc xóa qua API.

---

## 7. API contract MVP

### 7.1 Quy ước chung

- Base URL: `/api/v1`.
- Auth: `Authorization: Bearer <access_token>`.
- Tenant: `X-Organization-Id: <uuid>`.
- Payload và response dùng JSON, timestamp theo ISO 8601 UTC.
- List API dùng cursor pagination: `?limit=50&cursor=...`.
- Mutation tạo tài nguyên hỗ trợ `Idempotency-Key`.
- Mọi response có `requestId`.

Response thành công:

```json
{
  "data": {},
  "meta": { "requestId": "req_..." }
}
```

Response lỗi:

```json
{
  "error": {
    "code": "TASK_NOT_FOUND",
    "message": "Task không tồn tại hoặc không thuộc tổ chức hiện tại",
    "details": {}
  },
  "meta": { "requestId": "req_..." }
}
```

Các mã lỗi nền tảng: `UNAUTHENTICATED`, `FORBIDDEN`, `VALIDATION_ERROR`, `RESOURCE_NOT_FOUND`, `CONFLICT`, `RATE_LIMITED`, `INTERNAL_ERROR`.

### 7.2 Endpoint chính

| Method | Endpoint | Mục đích |
|---|---|---|
| `POST` | `/auth/login` | Đăng nhập |
| `POST` | `/auth/refresh` | Đổi access token |
| `GET` | `/me` | Hồ sơ và danh sách membership |
| `GET/POST` | `/organizations` | Danh sách/tạo tổ chức |
| `GET/POST` | `/departments` | Danh sách/tạo phòng ban |
| `GET/POST` | `/members` | Danh sách/mời thành viên |
| `PATCH` | `/members/:userId` | Đổi role/trạng thái membership |
| `GET/POST` | `/projects` | Danh sách/tạo dự án |
| `GET/PATCH/DELETE` | `/projects/:projectId` | Chi tiết/sửa/xóa mềm dự án |
| `GET/POST` | `/projects/:projectId/milestones` | Danh sách/tạo milestone |
| `PATCH/DELETE` | `/milestones/:milestoneId` | Sửa/xóa milestone |
| `GET/POST` | `/tasks` | Danh sách/tạo task |
| `GET/PATCH/DELETE` | `/tasks/:taskId` | Chi tiết/sửa/xóa mềm task |
| `PUT` | `/tasks/:taskId/assignees` | Thay danh sách người nhận |
| `GET/POST` | `/tasks/:taskId/comments` | Đọc/tạo bình luận |
| `GET/POST` | `/channels` | Danh sách/tạo kênh |
| `GET/POST` | `/channels/:channelId/messages` | Lịch sử/gửi tin nhắn |
| `POST` | `/ai/task-drafts` | Tạo task nháp từ một message có lệnh `@AI` |
| `GET/PATCH` | `/ai/task-drafts/:draftId` | Xem/chỉnh task nháp |
| `POST` | `/ai/task-drafts/:draftId/approve` | Duyệt và tạo task thật |
| `POST` | `/ai/task-drafts/:draftId/reject` | Từ chối task nháp |
| `GET/POST` | `/reports/drafts` | Danh sách/yêu cầu AI soạn report draft |
| `GET/PATCH` | `/reports/drafts/:draftId` | Xem/chỉnh report draft |
| `POST` | `/reports/drafts/:draftId/approve` | Duyệt report draft |
| `POST` | `/reports/drafts/:draftId/send` | Gửi report đã duyệt |
| `GET/PATCH` | `/reminder-preferences/me` | Đọc/sửa cấu hình nhắc cá nhân |
| `GET/POST` | `/reminder-policies` | Đọc/tạo policy của tổ chức |
| `PATCH` | `/reminder-policies/:policyId` | Sửa policy |
| `GET` | `/reminders` | Tra cứu lịch sử và trạng thái reminder |
| `POST` | `/reminders/:reminderId/retry` | Admin retry thủ công một reminder lỗi |
| `GET` | `/notifications` | Danh sách thông báo |
| `POST` | `/notifications/:notificationId/read` | Đánh dấu đã đọc |
| `GET` | `/follow-up/evaluations` | Danh sách task có nguy cơ và lý do |
| `GET` | `/audit-logs` | Tra cứu audit log |

`DELETE` trong MVP là xóa mềm với `deleted_at`; dữ liệu audit và reminder attempt không bị xóa.

### 7.3 WebSocket contract

- Namespace: `/realtime`.
- Client gửi access token và `organizationId` khi handshake.
- Event từ client: `channel.join`, `channel.leave`, `message.send`, `message.read`, `presence.ping`.
- Event từ server: `message.created`, `message.read`, `ai.task_draft.created`, `report.draft.created`, `task.created`, `task.updated`, `task.deleted`, `notification.created`, `reminder.sent`.
- Mỗi event có `eventId`, `orgId`, `occurredAt`, `type`, `data`.
- Client phải bỏ qua event trùng `eventId` và refetch REST khi phát hiện version bị thiếu.
- Server không nhận mutation task qua WebSocket; task mutation đi qua REST để áp dụng validation, RBAC và idempotency thống nhất.
- Khi message có `@AI tạo task`, server lưu message trước, phát job tạo draft bất đồng bộ và chỉ tạo task thật qua endpoint approve.

---

## 8. Retry, idempotency và notification delivery

### 8.1 Tạo reminder không trùng

- Một logical reminder có `dedupe_key`:
  `orgId:taskId:userId:ruleKey:remindAt:channel`.
- Database có unique index `(org_id, dedupe_key)`.
- Khi task/deadline/assignee/policy thay đổi, Reminder Service upsert lịch mới và cancel reminder cũ chưa gửi trong cùng transaction.
- Task mutation ghi `outbox_events` cùng transaction; worker phát event theo transactional outbox để tránh trạng thái lưu task thành công nhưng không lập lịch reminder.

### 8.2 Queue và retry

- Mỗi BullMQ job dùng `jobId = reminder:{reminderId}:{channel}`.
- Worker claim reminder bằng cập nhật có điều kiện từ `scheduled` sang `processing`; chỉ một worker thắng.
- Email retry tối đa 5 lần với exponential backoff và jitter.
- Không retry lỗi vĩnh viễn như địa chỉ email không hợp lệ hoặc người dùng đã opt-out.
- Lỗi tạm thời như timeout, HTTP 429 và HTTP 5xx được retry.
- Sau lần cuối, reminder chuyển `failed`, ghi `last_error`, tạo cảnh báo cho Admin và giữ job trong dead-letter view.
- Admin retry thủ công tạo attempt mới nhưng vẫn dùng cùng `reminderId` và dedupe context.

### 8.3 Chống gửi lặp

- Trước khi gửi, worker kiểm tra `sent_at`, trạng thái, opt-in hiện tại và phiên bản deadline.
- Nếu provider hỗ trợ idempotency key, truyền `reminderId` làm provider key.
- Sau khi provider nhận email, lưu `provider_message_id` vào `reminder_attempts`.
- Nếu worker mất kết nối sau khi provider đã nhận nhưng trước khi DB commit, lần retry phải tra cứu provider bằng idempotency key/message reference trước khi gửi lại.
- In-app notification có unique `(org_id, dedupe_key)` và được tạo cùng transaction đánh dấu reminder thành công.
- WebSocket có delivery at-least-once; client dedupe bằng `eventId`.

### 8.4 Idempotency cho AI draft và phê duyệt

- Task draft dùng `dedupe_key = orgId:sourceMessageId:promptVersion`; retry job không tạo nhiều draft cho cùng một lệnh.
- Approve task draft bắt buộc `Idempotency-Key`; transaction khóa draft, kiểm tra trạng thái `pending`, tạo task và cập nhật `approved_task_id` một lần.
- Hai request approve đồng thời phải trả về cùng task đã tạo; request sau không tạo bản ghi thứ hai.
- Report draft dùng `dedupe_key = orgId:scope:period:sourceVersion:promptVersion`.
- Gửi report chỉ hợp lệ khi trạng thái `approved`; email report dùng idempotency key `report:{draftId}:{recipientSetHash}`.
- Khi dữ liệu nguồn thay đổi sau lúc tạo report draft, UI hiển thị cảnh báo stale và yêu cầu Manager xác nhận hoặc tạo lại draft.

### 8.5 Quan sát vận hành

- Metrics: số reminder scheduled/sent/failed, retry count, queue lag, email bounce và duplicate prevented.
- Log luôn có `requestId`, `orgId`, `reminderId`, `jobId`; không ghi nội dung nhạy cảm hoặc access token.
- Cảnh báo khi queue lag trên 5 phút, failure rate email trên 5% trong 15 phút hoặc dead-letter tăng liên tục.

---

## 9. Acceptance criteria cho MVP sáu tuần

### 9.1 Auth, tổ chức và phân quyền

- Người dùng đăng nhập, refresh token và đăng xuất được.
- Một người có thể thuộc nhiều tổ chức và chuyển tổ chức hiện tại.
- Admin quản lý phòng ban, mời/khóa thành viên và đổi role.
- Manager/Member không truy cập được tài nguyên ngoài quyền.
- Kiểm thử tự động chứng minh ID của tổ chức A không thể đọc/sửa từ phiên của tổ chức B, kể cả khi biết UUID.

### 9.2 Task

- Người có quyền tạo, xem, sửa, xóa mềm và lọc task.
- Task hỗ trợ nhiều người nhận, deadline, P1–P4, checklist, tiến độ và 5 trạng thái đã định nghĩa.
- Kanban kéo thả cập nhật trạng thái; thay đổi xuất hiện trên hai client cùng tổ chức trong tối đa 2 giây ở điều kiện mạng bình thường.
- Mọi mutation quan trọng có audit log gồm người thực hiện, thời gian và before/after.
- Gửi lại cùng `Idempotency-Key` không tạo task trùng.

### 9.3 Dự án và milestone

- Manager tạo/sửa/xóa mềm dự án và milestone trong phạm vi được cấp.
- Task có thể gắn/bỏ khỏi dự án.
- Tiến độ dự án phản ánh task hoàn thành theo công thức đã công bố.
- Milestone hiển thị trạng thái đúng hạn/quá hạn và danh sách task liên quan.
- Lọc Kanban theo dự án trả đúng dữ liệu của tổ chức hiện tại.

### 9.4 Chat realtime

- Thành viên gửi/nhận tin nhắn văn bản 1-1 và trong kênh phòng ban.
- Tin nhắn được lưu trước khi phát realtime; reconnect không làm mất lịch sử.
- Người ngoài channel không đọc hoặc gửi tin.
- Hai client online nhận `message.created` trong tối đa 2 giây ở điều kiện mạng bình thường.
- Client reconnect lấy được các tin sau cursor cuối và không hiển thị trùng event.
- Thread theo task và trạng thái đã đọc hoạt động.

### 9.5 Reminder in-app và email

- Tạo/giao task có deadline lập đúng các mốc 24 giờ, 1 giờ và quá hạn theo timezone người nhận.
- Đổi deadline, người nhận hoặc trạng thái hoàn thành cập nhật/cancel lịch reminder cũ.
- Quiet hours và email opt-out được tôn trọng.
- Reminder in-app xuất hiện trong Notification Center và qua WebSocket.
- Email provider trả lỗi tạm thời được retry theo policy; lỗi cuối hiển thị cho Admin.
- Cùng một logical reminder không tạo notification hoặc email trùng trong các bài test retry/concurrency.
- Escalation quá hạn 24 giờ chỉ gửi khi policy bật và Manager có membership hoạt động.

### 9.6 AI theo dõi, task draft và report draft

- AI chỉ nhận dữ liệu task/reminder đã tối thiểu hóa trong đúng tenant.
- Kết quả đánh giá có risk level, lý do, rule/model version và thời gian.
- AI có thể điều chỉnh mốc trong giới hạn Admin đặt; không thể vượt quiet hours hoặc frequency cap.
- AI chỉ xử lý chat khi message có `@AI tạo task`; context giới hạn trong channel/thread mà người yêu cầu được phép đọc.
- Kết quả từ chat luôn là task draft, không phải task thật; phải có nút duyệt, chỉnh sửa và từ chối.
- Người duyệt phải có quyền tạo/giao task và người nhận được chọn phải là thành viên hoạt động trong cùng tổ chức.
- Approve một draft nhiều lần hoặc đồng thời chỉ tạo đúng một task.
- AI soạn report draft từ số liệu truy vấn xác định; số liệu và nhận định có liên kết nguồn.
- Report draft không được gửi trước khi Manager duyệt; mọi lần chỉnh sửa, duyệt và gửi có audit log.
- AI không có quyền tự nhận task, tự chọn người nhận, thay đổi task hiện hữu hoặc tự gửi báo cáo.
- Khi LLM timeout hoặc bị tắt, reminder theo rule vẫn được gửi đúng lịch.
- Mọi nội dung do AI tạo được gắn `ai_generated=true` và lưu audit.

### 9.7 Phi chức năng và Definition of Done

- API đọc thông thường đạt p95 dưới 500 ms với bộ dữ liệu kiểm thử 50 người/10.000 task, không tính upload.
- Không có lỗi mức Critical/High từ dependency scan và security review trước release.
- Unit test cho domain rule; integration test cho API/DB/queue; end-to-end test cho task, chat, AI draft, report draft và reminder.
- Migration có đường rollback; backup/restore PostgreSQL được chạy thử.
- Dashboard quan sát queue, API error, WebSocket connection và email delivery sẵn sàng trước UAT.
- UAT được Admin, Manager và Member đại diện ký duyệt.

---

## 10. Kế hoạch triển khai MVP trong sáu tuần

Phạm vi sáu tuần **có bao gồm** NestJS backend, chat realtime, dự án, milestone, in-app notification, email reminder, AI tạo task nháp từ chat và AI soạn report draft.

| Tuần | Kết quả bắt buộc |
|---|---|
| **1** | Monorepo, CI, Docker local, NestJS modules, PostgreSQL migration, auth, organization context và RBAC nền tảng |
| **2** | Department/member, Task CRUD, assignee, checklist, audit log và REST contract |
| **3** | Project/milestone, Kanban/List, project filter, progress rule và optimistic UI |
| **4** | Channel/message persistence, Socket.io, room tenant-safe, reconnect/cursor và in-app Notification Center |
| **5** | BullMQ/Redis, transactional outbox, reminder/email, AI follow-up, task draft từ `@AI` và report draft |
| **6** | Approval/idempotency hardening, E2E/UAT, tenant isolation, load test, observability, backup/restore và production |

Điều kiện để giữ mốc sáu tuần:

- Team tối thiểu: 1 PM/Designer, 2 Fullstack và 1 QA/Automation part-time; AI Engineer part-time ở tuần 5.
- Không thêm calendar hai chiều, Zalo/Teams, SSO, PWA push, AI hỏi đáp tổng quát, AI tự giao việc hoặc báo cáo tự gửi vào MVP.
- Giao diện dùng design system/prototype hiện có; hạn chế thay đổi UX lớn sau tuần 2.
- File attachment nâng cao, reaction, pin và full-text search có thể lùi sau MVP nếu ảnh hưởng critical path.

### Sau MVP

| Giai đoạn | Phạm vi |
|---|---|
| **Phase 2** | Tối ưu mô hình theo dõi, analytics reminder, mở rộng template report, calendar Google/Outlook, PWA push |
| **Phase 3** | Zalo/Teams, SSO, API public, tích hợp Jira/GitHub |
| **Không nằm trong định hướng hiện tại** | AI nhận task, tự chọn/giao việc, tự gửi báo cáo hoặc tự thay đổi task/dự án |

---

## 11. Ngôn ngữ thiết kế

- Phong cách clean, sáng, nhiều khoảng trắng; tham chiếu Linear/Notion.
- Primary Indigo `#4F46E5`, nền `#F7F8FA`.
- Màu và avatar AI chỉ dùng cho insight, reminder và draft; không hiển thị AI trong danh sách người nhận task.
- P1 đỏ, P2 cam, P3 xanh dương, P4 xám.
- Desktop-first; responsive cho luồng xem/cập nhật task, chat và notification.
- Font Inter, hỗ trợ tiếng Việt.

Xem prototype tại `prototype/index.html`. Prototype phải được hiểu là bản minh họa UI; dữ liệu và hành động hiện tại là mô phỏng.

---

## 12. Bảo mật và quyền riêng tư

- RBAC theo organization, role, phòng ban và project scope.
- Tenant isolation ở Guard/Repository, composite foreign key và PostgreSQL RLS.
- AI chỉ nhận dữ liệu tối thiểu cho reminder/report hoặc message có lệnh `@AI`; context chat phải giới hạn, có quyền và được ghi audit.
- Audit log append-only cho mutation quan trọng, follow-up evaluation và reminder delivery.
- TLS khi truyền; mã hóa storage/database theo năng lực nhà cung cấp.
- Secret nằm trong secret manager, không commit vào source.
- Access token ngắn hạn, refresh token rotation và revoke khi membership bị khóa.
- Email unsubscribe/opt-out và retention policy tuân theo cấu hình tổ chức và quy định áp dụng.

---

## 13. Ước tính vận hành mỗi tháng cho khoảng 50 người dùng

| Hạng mục | Chi phí ước tính |
|---|---|
| Backend + PostgreSQL + Redis | $50–100 |
| Email + object storage | $10–30 |
| LLM cho follow-up, task draft và report draft | $20–80 |
| Monitoring/logging | $0–30 |
| **Tổng** | **khoảng $80–240/tháng** |

Chi phí thực tế phụ thuộc số tin nhắn realtime, tần suất reminder, thời gian lưu log và lưu lượng email.
