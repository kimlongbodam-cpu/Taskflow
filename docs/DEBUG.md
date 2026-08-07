# TeamFlow — Checklist debug

Dùng khi: không login được, API “chết”, chat không realtime, toast lỗi, 500…

## 0. Thu thập nhanh (30 giây)

| Kiểm tra | Lệnh / chỗ |
|---|---|
| FE sống? | http://localhost:3000 → mở được |
| API sống? | http://localhost:4000/api/v1/health → `{ "data": { "status": "ok" } }` |
| Postgres? | Service `postgresql-x64-16` Running; port **5432** listen |
| Env FE | `frontend/.env.local` → `NEXT_PUBLIC_API_BASE_URL=http://localhost:4000/api/v1` |
| Env BE | `backend/.env` → `DATABASE_URL`, `PORT=4000`, JWT secrets |

**RequestId:** mọi lỗi API có `meta.requestId` + header `X-Request-Id`.  
Toast/DevTools (dev) hiện dạng `… (CODE · ab12cd34)`.  
Grep log backend:

```text
requestId=ab12cd34-....
```

(PowerShell) nếu API ghi file:

```powershell
Select-String -Path D:\Taskflow\backend\api.log -Pattern "requestId=..."
```

---

## 1. Không đăng nhập được

### 1.1 UI không báo rõ / “failed to fetch”

| # | Check | OK thì |
|---|---|---|
| 1 | `GET /api/v1/health` | `status: ok` |
| 2 | API process listen **4000** | `Get-NetTCPConnection -LocalPort 4000 -State Listen` |
| 3 | CORS / origin | FE `localhost:3000`, BE `FRONTEND_ORIGIN` mặc định khớp |
| 4 | Console Network tab | `POST …/auth/login` — failed hay 401? |

**Sửa thường gặp:** API bị tắt → chạy `backend\start-api.cmd` hoặc:

```powershell
cd D:\Taskflow\backend
node dist-run\main.js
# hoặc: npx nest build; node dist-run\main.js
```

### 1.2 Login 401 `INVALID_CREDENTIALS`

| # | Check |
|---|---|
| 1 | Email/password seed: `minh@teamflow.local` / `TeamFlow@123` |
| 2 | DB seed đã chạy? `npx prisma db seed` trong `backend` |
| 3 | Đúng database trong `DATABASE_URL` |

### 1.3 Login OK nhưng vào app trống / bị đẩy ra

| # | Check |
|---|---|
| 1 | `GET /me` với Bearer token |
| 2 | User có membership `ACTIVE`? |
| 3 | LocalStorage session bị token hết hạn → clear site data, login lại |
| 4 | Code: `AUTHENTICATION_REQUIRED`, `UNAUTHENTICATED` |

### 1.4 Sau login: `ORGANIZATION_REQUIRED` / `ORGANIZATION_ACCESS_DENIED`

| # | Check |
|---|---|
| 1 | FE gửi header `X-Organization-Id` (session sau `/me`) |
| 2 | Org id đúng org seed |
| 3 | Membership status ACTIVE |

---

## 2. API 500 / `INTERNAL_ERROR`

1. Copy **requestId** từ toast hoặc Network → Response JSON.  
2. Tìm trong log API dòng `status=500 code=INTERNAL_ERROR requestId=…`.  
3. Đọc stack (Prisma, null, …).  
4. Reproduce bằng curl/Invoke-RestMethod cùng path + token.

Hay gặp:

| Hiện tượng | Gợi ý |
|---|---|
| Prisma validation | Nested create / field sai schema |
| DB connection | Postgres tắt / sai `DATABASE_URL` |
| Build cũ | `nest build` rồi restart `node dist-run/main.js` |

---

## 3. Tasks / Projects

| Triệu chứng | Code / hướng |
|---|---|
| Không load list | Network + `ORGANIZATION_*` + health |
| Tạo task fail | `INVALID_ASSIGNEE`, `INVALID_PROJECT`, `VALIDATION_ERROR` |
| Sửa task “đã bị người khác đổi” | `TASK_VERSION_CONFLICT` → refresh list, gửi lại `version` |
| Idempotency | `IDEMPOTENCY_KEY_REQUIRED` / `IDEMPOTENCY_KEY_REUSED` |

---

## 4. Chat

| Triệu chứng | Check |
|---|---|
| Không load kênh | `GET /channels` + org header |
| Gửi tin không thấy | Socket namespace `ws://localhost:4000/realtime`; join channel; fallback poll 8s |
| Realtime im | JWT hết hạn trên socket → login lại; log `Socket auth failed` |
| Tạo nhóm fail | `INVALID_CHANNEL_NAME`, `CHANNEL_NAME_EXISTS`, `INVALID_MEMBER` |
| Vào kênh 403 | `CHANNEL_ACCESS_DENIED` — không phải member |

Socket events hữu ích: `message.created`, `channel.created`.

---

## 5. Members / Departments

| Code | Ý nghĩa ngắn |
|---|---|
| `MEMBER_EXISTS` | Đã trong org |
| `LAST_ADMIN` | Không hạ/xóa admin cuối |
| `DEPARTMENT_IN_USE` | Còn project/con — không xóa |
| `DEPARTMENT_NAME_EXISTS` | Trùng tên |

---

## 6. Frontend chỉ “lỗi lạ”

1. DevTools → **Console**: dòng `[api] … { code, status, requestId }`  
2. DevTools → **Network**: response body `error.code` + `meta.requestId`  
3. So với [ERROR_CODES.md](./ERROR_CODES.md)  
4. Hard refresh (Ctrl+F5) nếu FE HMR lệch API mới  

---

## 7. Checklist “chạy lại máy” (dev local)

```text
[ ] Postgres Running (5432)
[ ] Backend: node dist-run/main.js  (hoặc start-api.cmd) → health ok
[ ] Frontend: npm run dev -p 3000
[ ] Login seed account
[ ] Network: X-Request-Id trên request/response
```

### PowerShell health nhanh

```powershell
Invoke-RestMethod http://localhost:4000/api/v1/health
Invoke-RestMethod http://localhost:4000/api/v1/auth/login -Method POST `
  -ContentType "application/json" `
  -Body '{"email":"minh@teamflow.local","password":"TeamFlow@123"}'
```

---

## 8. Quy ước khi sửa bug

1. **Không** nuốt lỗi không log — backend filter đã log `requestId`.  
2. Throw có **code ổn định** (`ErrorCodes` / `ApiException`), message tiếng Việt cho user.  
3. FE: `formatApiError` + `logApiError` (không hardcode chỉ `error.message`).  
4. Doc: code mới → cập nhật `ERROR_CODES.md` + `error-codes.ts`.  
5. Reproduce bằng requestId trước khi “đoán”.

Xem thêm: [ARCHITECTURE.md](./ARCHITECTURE.md), [ERROR_CODES.md](./ERROR_CODES.md).
