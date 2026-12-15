//! Checklist, labels, comments and attachments of a task.

use std::collections::HashSet;

use axum::{
    body::Body,
    extract::{DefaultBodyLimit, Multipart, State},
    http::header,
    response::{IntoResponse, Response},
    routing::{delete, get, patch},
    Router,
};
use chrono::{DateTime, Utc};
use regex::Regex;
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::PgPool;
use tokio_util::io::ReaderStream;
use uuid::Uuid;

use crate::{
    auth::OrgCtx,
    error::{require_text, ApiJson, ApiPath, ApiResult, AppError},
    notify::{self, NewNotification},
    response::Data,
    routes::tasks::{assignee_ids, find_task},
    state::AppState,
};

pub const MAX_FILE_BYTES: usize = 8 * 1024 * 1024;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/tasks/meta/labels", get(list_labels).post(create_label))
        .route("/tasks/{id}/labels", axum::routing::post(set_labels))
        .route(
            "/tasks/{id}/checklist",
            axum::routing::post(add_checklist_item),
        )
        .route(
            "/tasks/{id}/checklist/{item_id}",
            patch(update_checklist_item).delete(delete_checklist_item),
        )
        .route("/tasks/{id}/comments", get(list_comments).post(add_comment))
        .route(
            "/tasks/{id}/attachments",
            get(list_attachments)
                .post(upload_attachment)
                .layer(DefaultBodyLimit::max(MAX_FILE_BYTES + 64 * 1024)),
        )
        .route(
            "/tasks/{id}/attachments/{attachment_id}",
            delete(delete_attachment),
        )
        .route(
            "/tasks/attachments/{attachment_id}/download",
            get(download_attachment),
        )
}

// ─── Checklist ──────────────────────────────────────────────────────────────

#[derive(Deserialize)]
struct NewItem {
    title: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ItemPatch {
    title: Option<String>,
    is_done: Option<bool>,
}

fn item_json(id: Uuid, title: String, is_done: bool, position: i32) -> Value {
    json!({ "id": id, "title": title, "isDone": is_done, "position": position })
}

/// Keeps task progress in line with its checklist (a finished task stays at 100%).
async fn sync_progress(db: &PgPool, task_id: Uuid) -> ApiResult<()> {
    sqlx::query(
        "UPDATE tasks SET progress = sub.pct, updated_at = now()
         FROM (SELECT round(100.0 * count(*) FILTER (WHERE is_done) / count(*))::int AS pct
               FROM checklist_items WHERE task_id = $1 HAVING count(*) > 0) sub
         WHERE id = $1 AND status <> 'DONE'",
    )
    .bind(task_id)
    .execute(db)
    .await?;
    Ok(())
}

async fn add_checklist_item(
    State(state): State<AppState>,
    ctx: OrgCtx,
    ApiPath(task_id): ApiPath<Uuid>,
    ApiJson(body): ApiJson<NewItem>,
) -> ApiResult<Data<Value>> {
    find_task(&state.db, ctx.org_id, task_id).await?;
    let title = require_text(&body.title, "Nội dung", 1, 300)?;
    let (id, position): (Uuid, i32) = sqlx::query_as(
        "INSERT INTO checklist_items (task_id, title, position)
         VALUES ($1, $2, (SELECT COALESCE(max(position) + 1, 0) FROM checklist_items WHERE task_id = $1))
         RETURNING id, position",
    )
    .bind(task_id)
    .bind(&title)
    .fetch_one(&state.db)
    .await?;
    sync_progress(&state.db, task_id).await?;
    Ok(Data(item_json(id, title, false, position)))
}

async fn update_checklist_item(
    State(state): State<AppState>,
    ctx: OrgCtx,
    ApiPath((task_id, item_id)): ApiPath<(Uuid, Uuid)>,
    ApiJson(body): ApiJson<ItemPatch>,
) -> ApiResult<Data<Value>> {
    find_task(&state.db, ctx.org_id, task_id).await?;
    let title = body
        .title
        .as_deref()
        .map(|t| require_text(t, "Nội dung", 1, 300))
        .transpose()?;
    let row: Option<(Uuid, String, bool, i32)> = sqlx::query_as(
        "UPDATE checklist_items SET title = COALESCE($3, title), is_done = COALESCE($4, is_done)
         WHERE id = $1 AND task_id = $2 RETURNING id, title, is_done, position",
    )
    .bind(item_id)
    .bind(task_id)
    .bind(title)
    .bind(body.is_done)
    .fetch_optional(&state.db)
    .await?;
    let (id, title, is_done, position) = row.ok_or_else(|| {
        AppError::not_found("CHECKLIST_ITEM_NOT_FOUND", "Mục checklist không tồn tại")
    })?;
    sync_progress(&state.db, task_id).await?;
    Ok(Data(item_json(id, title, is_done, position)))
}

async fn delete_checklist_item(
    State(state): State<AppState>,
    ctx: OrgCtx,
    ApiPath((task_id, item_id)): ApiPath<(Uuid, Uuid)>,
) -> ApiResult<Data<Value>> {
    find_task(&state.db, ctx.org_id, task_id).await?;
    let deleted = sqlx::query("DELETE FROM checklist_items WHERE id = $1 AND task_id = $2")
        .bind(item_id)
        .bind(task_id)
        .execute(&state.db)
        .await?
        .rows_affected();
    if deleted == 0 {
        return Err(AppError::not_found(
            "CHECKLIST_ITEM_NOT_FOUND",
            "Mục checklist không tồn tại",
        ));
    }
    sync_progress(&state.db, task_id).await?;
    Ok(Data(json!({ "id": item_id, "deleted": true })))
}

// ─── Labels ─────────────────────────────────────────────────────────────────

#[derive(Deserialize)]
struct NewLabel {
    name: String,
    color: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LabelSet {
    label_ids: Vec<Uuid>,
}

async fn list_labels(State(state): State<AppState>, ctx: OrgCtx) -> ApiResult<Data<Value>> {
    let rows: Vec<(Uuid, String, String)> = sqlx::query_as(
        "SELECT id, name, color FROM labels WHERE organization_id = $1 ORDER BY name",
    )
    .bind(ctx.org_id)
    .fetch_all(&state.db)
    .await?;
    Ok(Data(Value::Array(
        rows.into_iter()
            .map(|(id, name, color)| json!({ "id": id, "name": name, "color": color }))
            .collect(),
    )))
}

async fn create_label(
    State(state): State<AppState>,
    ctx: OrgCtx,
    ApiJson(body): ApiJson<NewLabel>,
) -> ApiResult<Data<Value>> {
    let name = require_text(&body.name, "Tên nhãn", 1, 40)?;
    let color = body.color.unwrap_or_else(|| "#4f46e5".into());
    let valid_color = color.len() == 7
        && color.starts_with('#')
        && color[1..].chars().all(|c| c.is_ascii_hexdigit());
    if !valid_color {
        return Err(AppError::validation("Màu phải có dạng #RRGGBB"));
    }
    let id: Option<Uuid> = sqlx::query_scalar(
        "INSERT INTO labels (organization_id, name, color) VALUES ($1, $2, $3)
         ON CONFLICT (organization_id, name) DO NOTHING RETURNING id",
    )
    .bind(ctx.org_id)
    .bind(&name)
    .bind(&color)
    .fetch_optional(&state.db)
    .await?;
    let id = id.ok_or_else(|| AppError::bad_request("LABEL_EXISTS", "Nhãn này đã tồn tại"))?;
    Ok(Data(json!({ "id": id, "name": name, "color": color })))
}

async fn set_labels(
    State(state): State<AppState>,
    ctx: OrgCtx,
    ApiPath(task_id): ApiPath<Uuid>,
    ApiJson(body): ApiJson<LabelSet>,
) -> ApiResult<Data<Value>> {
    find_task(&state.db, ctx.org_id, task_id).await?;
    let ids: Vec<Uuid> = body
        .label_ids
        .into_iter()
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();
    if ids.len() > 20 {
        return Err(AppError::validation("Tối đa 20 nhãn cho một task"));
    }
    let found: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM labels WHERE organization_id = $1 AND id = ANY($2)",
    )
    .bind(ctx.org_id)
    .bind(&ids)
    .fetch_one(&state.db)
    .await?;
    if found as usize != ids.len() {
        return Err(AppError::bad_request(
            "INVALID_LABEL",
            "Một hoặc nhiều nhãn không hợp lệ",
        ));
    }
    let mut tx = state.db.begin().await?;
    sqlx::query("DELETE FROM task_labels WHERE task_id = $1")
        .bind(task_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("INSERT INTO task_labels (task_id, label_id) SELECT $1, unnest($2::uuid[])")
        .bind(task_id)
        .bind(&ids)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    let rows: Vec<(Uuid, String, String)> = sqlx::query_as(
        "SELECT l.id, l.name, l.color FROM task_labels tl JOIN labels l ON l.id = tl.label_id
         WHERE tl.task_id = $1 ORDER BY l.name",
    )
    .bind(task_id)
    .fetch_all(&state.db)
    .await?;
    Ok(Data(Value::Array(
        rows.into_iter()
            .map(|(id, name, color)| json!({ "id": id, "name": name, "color": color }))
            .collect(),
    )))
}

// ─── Comments ───────────────────────────────────────────────────────────────

#[derive(Deserialize)]
struct NewComment {
    body: String,
}

pub async fn comments_for(db: &PgPool, task_id: Uuid) -> ApiResult<Vec<Value>> {
    let rows: Vec<(
        Uuid,
        String,
        Vec<Uuid>,
        DateTime<Utc>,
        Uuid,
        String,
        String,
        Option<String>,
    )> = sqlx::query_as(
        "SELECT c.id, c.body, c.mentioned_user_ids, c.created_at, u.id, u.name, u.email, u.avatar
         FROM task_comments c JOIN users u ON u.id = c.author_id
         WHERE c.task_id = $1 ORDER BY c.created_at",
    )
    .bind(task_id)
    .fetch_all(db)
    .await?;
    Ok(rows
        .into_iter()
        .map(
            |(id, body, mentioned, created_at, uid, name, email, avatar)| {
                json!({
                    "id": id, "body": body, "mentionedUserIds": mentioned, "createdAt": created_at,
                    "author": { "id": uid, "name": name, "email": email, "avatar": avatar },
                })
            },
        )
        .collect())
}

async fn list_comments(
    State(state): State<AppState>,
    ctx: OrgCtx,
    ApiPath(task_id): ApiPath<Uuid>,
) -> ApiResult<Data<Value>> {
    find_task(&state.db, ctx.org_id, task_id).await?;
    Ok(Data(Value::Array(comments_for(&state.db, task_id).await?)))
}

/// Finds `@Tên Thành Viên` (case-insensitive, longest name wins) and `@<uuid>` mentions.
pub fn parse_mentions(body: &str, members: &[(Uuid, String)]) -> Vec<Uuid> {
    let mut sorted: Vec<&(Uuid, String)> = members.iter().collect();
    sorted.sort_by_key(|(_, name)| std::cmp::Reverse(name.chars().count()));
    let mut found = Vec::new();
    // Matched mentions are blanked out so "@Lan Anh" is not also read as "@Lan".
    let mut remaining = body.to_string();
    for (id, name) in sorted {
        let pattern = format!(
            r"(?iu)(@{})(?:$|[^\p{{L}}\p{{N}}_])",
            regex::escape(name.trim())
        );
        let Ok(re) = Regex::new(&pattern) else {
            continue;
        };
        let spans: Vec<_> = re
            .captures_iter(&remaining)
            .filter_map(|c| c.get(1))
            .map(|m| m.range())
            .collect();
        if spans.is_empty() {
            continue;
        }
        if !found.contains(id) {
            found.push(*id);
        }
        for range in spans.into_iter().rev() {
            remaining.replace_range(range, " ");
        }
    }
    let uuid_re = Regex::new(
        r"@([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})",
    )
    .expect("static regex");
    for cap in uuid_re.captures_iter(body) {
        if let Ok(id) = Uuid::parse_str(&cap[1]) {
            if members.iter().any(|(m, _)| *m == id) && !found.contains(&id) {
                found.push(id);
            }
        }
    }
    found
}

async fn add_comment(
    State(state): State<AppState>,
    ctx: OrgCtx,
    ApiPath(task_id): ApiPath<Uuid>,
    ApiJson(body): ApiJson<NewComment>,
) -> ApiResult<Data<Value>> {
    let task = find_task(&state.db, ctx.org_id, task_id).await?;
    let text = require_text(&body.body, "Bình luận", 1, 4000)?;
    let members: Vec<(Uuid, String)> = sqlx::query_as(
        "SELECT u.id, u.name FROM organization_members m JOIN users u ON u.id = m.user_id
         WHERE m.organization_id = $1 AND m.status = 'ACTIVE'",
    )
    .bind(ctx.org_id)
    .fetch_all(&state.db)
    .await?;
    let mentioned = parse_mentions(&text, &members);

    let mut tx = state.db.begin().await?;
    let (id, created_at): (Uuid, DateTime<Utc>) = sqlx::query_as(
        "INSERT INTO task_comments (task_id, author_id, body, mentioned_user_ids) VALUES ($1, $2, $3, $4)
         RETURNING id, created_at",
    )
    .bind(task_id)
    .bind(ctx.user.id)
    .bind(&text)
    .bind(&mentioned)
    .fetch_one(&mut *tx)
    .await?;

    let preview: String = text.chars().take(140).collect();
    let mut notified: HashSet<Uuid> = HashSet::from([ctx.user.id]);
    for user_id in &mentioned {
        if notified.insert(*user_id) {
            notify::create(
                &mut *tx,
                NewNotification {
                    org_id: ctx.org_id,
                    user_id: *user_id,
                    kind: "task.mentioned",
                    title: format!("{} nhắc đến bạn trong #{}", ctx.user.name, task.number),
                    body: preview.clone(),
                    payload: json!({ "taskId": task_id, "commentId": id }),
                    dedupe_key: format!("task.mentioned:{id}:{user_id}"),
                },
            )
            .await?;
        }
    }
    let mut followers = assignee_ids(&state.db, task_id).await?;
    followers.push(task.creator_id);
    for user_id in followers {
        if notified.insert(user_id) {
            notify::create(
                &mut *tx,
                NewNotification {
                    org_id: ctx.org_id,
                    user_id,
                    kind: "task.commented",
                    title: format!("Bình luận mới ở #{}: {}", task.number, task.title),
                    body: format!("{}: {preview}", ctx.user.name),
                    payload: json!({ "taskId": task_id, "commentId": id }),
                    dedupe_key: format!("task.commented:{id}:{user_id}"),
                },
            )
            .await?;
        }
    }
    tx.commit().await?;

    Ok(Data(json!({
        "id": id, "body": text, "mentionedUserIds": mentioned, "createdAt": created_at,
        "author": { "id": ctx.user.id, "name": ctx.user.name, "email": ctx.user.email, "avatar": null },
    })))
}

// ─── Attachments ────────────────────────────────────────────────────────────

pub async fn attachments_for(db: &PgPool, task_id: Uuid) -> ApiResult<Vec<Value>> {
    let rows: Vec<(Uuid, String, String, i64, DateTime<Utc>, Uuid, String)> = sqlx::query_as(
        "SELECT a.id, a.file_name, a.mime_type, a.size_bytes, a.created_at, u.id, u.name
         FROM task_attachments a JOIN users u ON u.id = a.uploader_id
         WHERE a.task_id = $1 ORDER BY a.created_at DESC",
    )
    .bind(task_id)
    .fetch_all(db)
    .await?;
    Ok(rows
        .into_iter()
        .map(|(id, file_name, mime_type, size, created_at, uid, uname)| {
            json!({
                "id": id, "fileName": file_name, "mimeType": mime_type, "sizeBytes": size, "createdAt": created_at,
                "uploader": { "id": uid, "name": uname },
                "downloadUrl": format!("/api/v1/tasks/attachments/{id}/download"),
            })
        })
        .collect())
}

async fn list_attachments(
    State(state): State<AppState>,
    ctx: OrgCtx,
    ApiPath(task_id): ApiPath<Uuid>,
) -> ApiResult<Data<Value>> {
    find_task(&state.db, ctx.org_id, task_id).await?;
    Ok(Data(Value::Array(
        attachments_for(&state.db, task_id).await?,
    )))
}

/// Keeps letters (any script), digits and a few punctuation marks; everything else becomes `_`.
pub fn sanitize_file_name(raw: &str) -> String {
    let base = raw.rsplit(['/', '\\']).next().unwrap_or(raw);
    let cleaned: String = base
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || matches!(c, '.' | '-' | '_' | ' ' | '(' | ')') {
                c
            } else {
                '_'
            }
        })
        .take(180)
        .collect();
    let trimmed = cleaned.trim().trim_start_matches('.').to_string();
    if trimmed.is_empty() {
        "file".into()
    } else {
        trimmed
    }
}

async fn upload_attachment(
    State(state): State<AppState>,
    ctx: OrgCtx,
    ApiPath(task_id): ApiPath<Uuid>,
    mut multipart: Multipart,
) -> ApiResult<Data<Value>> {
    find_task(&state.db, ctx.org_id, task_id).await?;
    let too_large = || AppError::bad_request("FILE_TOO_LARGE", "File tối đa 8MB");

    let mut file = None;
    while let Some(field) = multipart.next_field().await.map_err(|_| too_large())? {
        if field.name() != Some("file") {
            continue;
        }
        let name = sanitize_file_name(field.file_name().unwrap_or("file"));
        let mime = field
            .content_type()
            .unwrap_or("application/octet-stream")
            .chars()
            .take(120)
            .collect::<String>();
        let bytes = field.bytes().await.map_err(|_| too_large())?;
        file = Some((name, mime, bytes));
        break;
    }
    let (file_name, mime_type, bytes) =
        file.ok_or_else(|| AppError::bad_request("FILE_REQUIRED", "Chưa chọn file"))?;
    if bytes.is_empty() {
        return Err(AppError::bad_request("FILE_REQUIRED", "File rỗng"));
    }
    if bytes.len() > MAX_FILE_BYTES {
        return Err(too_large());
    }

    let id = Uuid::new_v4();
    // The stored name is only ids, so the user-provided name never reaches the filesystem.
    let dir = state
        .config
        .upload_dir
        .join(ctx.org_id.to_string())
        .join(task_id.to_string());
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(anyhow::Error::from)?;
    let path = dir.join(id.to_string());
    tokio::fs::write(&path, &bytes)
        .await
        .map_err(anyhow::Error::from)?;

    let saved = sqlx::query(
        "INSERT INTO task_attachments (id, task_id, uploader_id, file_name, mime_type, size_bytes, storage_path)
         VALUES ($1, $2, $3, $4, $5, $6, $7)",
    )
    .bind(id)
    .bind(task_id)
    .bind(ctx.user.id)
    .bind(&file_name)
    .bind(&mime_type)
    .bind(bytes.len() as i64)
    .bind(path.to_string_lossy().to_string())
    .execute(&state.db)
    .await;
    if let Err(e) = saved {
        let _ = tokio::fs::remove_file(&path).await;
        return Err(e.into());
    }

    Ok(Data(json!({
        "id": id, "fileName": file_name, "mimeType": mime_type, "sizeBytes": bytes.len(), "createdAt": Utc::now(),
        "uploader": { "id": ctx.user.id, "name": ctx.user.name },
        "downloadUrl": format!("/api/v1/tasks/attachments/{id}/download"),
    })))
}

async fn delete_attachment(
    State(state): State<AppState>,
    ctx: OrgCtx,
    ApiPath((task_id, attachment_id)): ApiPath<(Uuid, Uuid)>,
) -> ApiResult<Data<Value>> {
    find_task(&state.db, ctx.org_id, task_id).await?;
    let path: Option<String> = sqlx::query_scalar(
        "DELETE FROM task_attachments WHERE id = $1 AND task_id = $2 RETURNING storage_path",
    )
    .bind(attachment_id)
    .bind(task_id)
    .fetch_optional(&state.db)
    .await?;
    let path =
        path.ok_or_else(|| AppError::not_found("ATTACHMENT_NOT_FOUND", "File không tồn tại"))?;
    let _ = tokio::fs::remove_file(path).await;
    Ok(Data(json!({ "id": attachment_id, "deleted": true })))
}

/// Types the browser may render as-is; anything else is served as an opaque download.
const SAFE_INLINE_TYPES: [&str; 6] = [
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
    "application/pdf",
    "text/plain",
];

async fn download_attachment(
    State(state): State<AppState>,
    ctx: OrgCtx,
    ApiPath(attachment_id): ApiPath<Uuid>,
) -> ApiResult<Response> {
    let row: Option<(String, String, String)> = sqlx::query_as(
        "SELECT a.file_name, a.mime_type, a.storage_path FROM task_attachments a
         JOIN tasks t ON t.id = a.task_id
         WHERE a.id = $1 AND t.organization_id = $2 AND t.deleted_at IS NULL",
    )
    .bind(attachment_id)
    .bind(ctx.org_id)
    .fetch_optional(&state.db)
    .await?;
    let not_found = || AppError::not_found("ATTACHMENT_NOT_FOUND", "File không tồn tại");
    let (file_name, mime, path) = row.ok_or_else(not_found)?;
    let file = tokio::fs::File::open(&path)
        .await
        .map_err(|_| not_found())?;

    let content_type = if SAFE_INLINE_TYPES.contains(&mime.as_str()) {
        mime
    } else {
        "application/octet-stream".into()
    };
    let ascii: String = file_name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || ".-_ ()".contains(c) {
                c
            } else {
                '_'
            }
        })
        .collect();
    let encoded: String = file_name
        .bytes()
        .map(|b| {
            if b.is_ascii_alphanumeric() || b".-_".contains(&b) {
                (b as char).to_string()
            } else {
                format!("%{b:02X}")
            }
        })
        .collect();
    let disposition = format!("attachment; filename=\"{ascii}\"; filename*=UTF-8''{encoded}");

    Ok((
        [
            (header::CONTENT_TYPE, content_type),
            (header::CONTENT_DISPOSITION, disposition),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff".into()),
        ],
        Body::from_stream(ReaderStream::new(file)),
    )
        .into_response())
}
