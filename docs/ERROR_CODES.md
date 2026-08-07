# TeamFlow — API Error codes

> Canonical list. Source of truth for TypeScript: `backend/src/common/errors/error-codes.ts`.  
> Keep this file in sync when adding a code.

## Response shape

Success:

```json
{
  "data": { },
  "meta": { "requestId": "uuid" }
}
```

Error:

```json
{
  "error": {
    "code": "TASK_NOT_FOUND",
    "message": "Human-readable message (VI)",
    "details": { }
  },
  "meta": {
    "requestId": "uuid"
  }
}
```

Headers: `X-Request-Id` is always set (client may send one; server reuses or generates).

### Logging (backend)

```text
METHOD /api/v1/... status=404 code=TASK_NOT_FOUND requestId=... user=... org=... msg=...
```

- **4xx** → `Logger.warn`
- **5xx** → `Logger.error` + stack

Grep: `requestId=<id>` in API console / `backend/api.log`.

---

## Platform / transport

| Code | HTTP | When |
|---|---|---|
| `INTERNAL_ERROR` | 500 | Unhandled exception |
| `VALIDATION_ERROR` | 400 | DTO / class-validator fail |
| `NETWORK_ERROR` | 0 (client) | Browser cannot reach API |
| `HTTP_ERROR` | * | Non-OK response without body code |
| `RATE_LIMITED` | 429 | (reserved) |

## Auth

| Code | HTTP | When |
|---|---|---|
| `UNAUTHENTICATED` | 401 | Default unauthorized |
| `AUTHENTICATION_REQUIRED` | 401 | Missing user on guarded route |
| `INVALID_CREDENTIALS` | 401 | Login wrong email/password |
| `INVALID_REFRESH_TOKEN` | 401 | Refresh invalid |
| `REFRESH_TOKEN_REVOKED` | 401 | Refresh already used/revoked |
| `FORBIDDEN` | 403 | Generic forbid |
| `ROLE_REQUIRED` | 403 | Role decorator fail |

## Organization / members

| Code | HTTP | When |
|---|---|---|
| `ORGANIZATION_REQUIRED` | 400 | Missing `X-Organization-Id` |
| `ORGANIZATION_ACCESS_DENIED` | 403 | Not active member of org |
| `MEMBER_EXISTS` | 409 | Invite existing active member |
| `MEMBER_NOT_FOUND` | 404 | Patch unknown member |
| `CANNOT_ASSIGN_ADMIN` | 403 | Non-admin assigns ADMIN |
| `CANNOT_SUSPEND_SELF` | 400 | Suspend own account |
| `LAST_ADMIN` | 409 | Remove/suspend last admin |

## Idempotency / generic

| Code | HTTP | When |
|---|---|---|
| `RESOURCE_NOT_FOUND` | 404 | Generic not found |
| `CONFLICT` | 409 | Generic conflict |
| `IDEMPOTENCY_KEY_REQUIRED` | 400 | Create needs key |
| `IDEMPOTENCY_KEY_REUSED` | 409 | Key reused with different body |

## Tasks

| Code | HTTP | When |
|---|---|---|
| `TASK_NOT_FOUND` | 404 | |
| `TASK_VERSION_CONFLICT` | 409 | Optimistic lock fail |
| `INVALID_TASK_STATUS_TRANSITION` | 400 | Illegal status change |
| `INVALID_ASSIGNEE` | 400 | Assignee not in org |
| `INVALID_PROJECT` | 400 | Project not in org |
| `INVALID_DEPARTMENT` | 400 | Department invalid for task |

## Projects / milestones

| Code | HTTP | When |
|---|---|---|
| `PROJECT_NOT_FOUND` | 404 | |
| `MILESTONE_NOT_FOUND` | 404 | |
| `INVALID_OWNER` | 400 | Owner not in org |

## Departments

| Code | HTTP | When |
|---|---|---|
| `DEPARTMENT_NOT_FOUND` | 404 | |
| `DEPARTMENT_NAME_EXISTS` | 409 | Duplicate name |
| `DEPARTMENT_IN_USE` | 409 | Delete blocked |
| `INVALID_PARENT` | 400 | Bad parent dept |
| `INVALID_MANAGER` | 400 | Manager not in org |

## Chat

| Code | HTTP | When |
|---|---|---|
| `CHANNEL_NOT_FOUND` | 404 | |
| `CHANNEL_ACCESS_DENIED` | 403 | Not channel member |
| `CHANNEL_NAME_EXISTS` | 409 | Custom group name taken |
| `INVALID_CHANNEL_NAME` | 400 | Name too short after normalize |
| `INVALID_MEMBER` | 400 | Member not active in org |
| `DIRECT_SELF` | 400 | Mở chat 1-1 với chính mình |
| `EMPTY_MESSAGE` | 400 | Empty body |
| `INVALID_PAYLOAD` | 400 | Socket payload invalid |

## Notifications

| Code | HTTP | When |
|---|---|---|
| `NOTIFICATION_NOT_FOUND` | 404 | |

## Reports

| Code | HTTP | When |
|---|---|---|
| `REPORT_DRAFT_NOT_FOUND` | 404 | Duyệt/từ chối nháp không tồn tại |

---

## Thêm code mới

1. Thêm vào `ErrorCodes` trong `backend/src/common/errors/error-codes.ts`
2. (Tuỳ chọn) map HTTP trong `ErrorCodeHttpStatus`
3. Throw: `throw new ApiException(ErrorCodes.X, "…")` hoặc `{ code, message }` trong Nest `HttpException`
4. Cập nhật bảng trong file này
5. FE: dùng `error.code` nếu cần UX đặc biệt (vd. `TASK_VERSION_CONFLICT` → refresh list)
