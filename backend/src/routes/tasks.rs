use std::collections::{HashMap, HashSet};

use axum::{extract::State, routing::get, Router};
use chrono::{DateTime, Utc};
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::PgPool;
use uuid::Uuid;

use crate::{
    auth::OrgCtx,
    error::{
        double_option, optional_text, require_text, ApiJson, ApiPath, ApiQuery, ApiResult, AppError,
    },
    notify::{self, NewNotification},
    response::Data,
    routes::{projects::escape_like, task_extras},
    state::AppState,
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/tasks", get(list).post(create))
        .route("/tasks/{id}", get(get_one).patch(update).delete(remove))
        .merge(task_extras::router())
}

pub const STATUSES: [&str; 4] = ["NEW", "DOING", "REVIEW", "DONE"];
pub const PRIORITIES: [&str; 4] = ["P1", "P2", "P3", "P4"];
const MAX_ASSIGNEES: usize = 20;

#[derive(sqlx::FromRow)]
struct TaskRow {
    id: Uuid,
    organization_id: Uuid,
    number: i32,
    title: String,
    description: Option<String>,
    status: String,
    priority: String,
    progress: i32,
    due_at: Option<DateTime<Utc>>,
    version: i32,
    project_id: Option<Uuid>,
    project_name: Option<String>,
    creator_id: Uuid,
    creator_name: String,
    completed_at: Option<DateTime<Utc>>,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

const TASK_SELECT: &str =
    "SELECT t.id, t.organization_id, t.number, t.title, t.description, t.status, t.priority,
        t.progress, t.due_at, t.version, t.project_id, p.name AS project_name,
        t.creator_id, c.name AS creator_name, t.completed_at, t.created_at, t.updated_at
     FROM tasks t
     JOIN users c ON c.id = t.creator_id
     LEFT JOIN projects p ON p.id = t.project_id AND p.deleted_at IS NULL
     WHERE t.organization_id = $1 AND t.deleted_at IS NULL";

/// Builds the API representation for a batch of tasks with a fixed number of queries.
async fn present(db: &PgPool, rows: Vec<TaskRow>, with_details: bool) -> ApiResult<Vec<Value>> {
    let ids: Vec<Uuid> = rows.iter().map(|r| r.id).collect();
    if ids.is_empty() {
        return Ok(vec![]);
    }

    let mut assignees: HashMap<Uuid, Vec<Value>> = HashMap::new();
    let rows_a: Vec<(Uuid, Uuid, String, String, Option<String>, DateTime<Utc>)> = sqlx::query_as(
        "SELECT a.task_id, u.id, u.name, u.email, u.avatar, a.assigned_at
         FROM task_assignees a JOIN users u ON u.id = a.user_id
         WHERE a.task_id = ANY($1) ORDER BY u.name",
    )
    .bind(&ids)
    .fetch_all(db)
    .await?;
    for (task_id, id, name, email, avatar, assigned_at) in rows_a {
        assignees.entry(task_id).or_default().push(
            json!({ "id": id, "name": name, "email": email, "avatar": avatar, "assignedAt": assigned_at }),
        );
    }

    let mut checklist: HashMap<Uuid, Vec<Value>> = HashMap::new();
    let rows_c: Vec<(Uuid, Uuid, String, bool, i32)> = sqlx::query_as(
        "SELECT task_id, id, title, is_done, position FROM checklist_items
         WHERE task_id = ANY($1) ORDER BY position, created_at",
    )
    .bind(&ids)
    .fetch_all(db)
    .await?;
    for (task_id, id, title, is_done, position) in rows_c {
        checklist
            .entry(task_id)
            .or_default()
            .push(json!({ "id": id, "title": title, "isDone": is_done, "position": position }));
    }

    let mut labels: HashMap<Uuid, Vec<Value>> = HashMap::new();
    let rows_l: Vec<(Uuid, Uuid, String, String)> = sqlx::query_as(
        "SELECT tl.task_id, l.id, l.name, l.color FROM task_labels tl JOIN labels l ON l.id = tl.label_id
         WHERE tl.task_id = ANY($1) ORDER BY l.name",
    )
    .bind(&ids)
    .fetch_all(db)
    .await?;
    for (task_id, id, name, color) in rows_l {
        labels
            .entry(task_id)
            .or_default()
            .push(json!({ "id": id, "name": name, "color": color }));
    }

    let mut comment_stats: HashMap<Uuid, (i64, Vec<Uuid>)> = HashMap::new();
    let rows_s: Vec<(Uuid, i64, Vec<Uuid>)> = sqlx::query_as(
        "SELECT c.task_id, count(DISTINCT c.id),
                COALESCE(array_agg(DISTINCT m) FILTER (WHERE m IS NOT NULL), '{}')
         FROM task_comments c LEFT JOIN LATERAL unnest(c.mentioned_user_ids) AS m ON true
         WHERE c.task_id = ANY($1) GROUP BY c.task_id",
    )
    .bind(&ids)
    .fetch_all(db)
    .await?;
    for (task_id, count, mentioned) in rows_s {
        comment_stats.insert(task_id, (count, mentioned));
    }

    let mut last_comment: HashMap<Uuid, Value> = HashMap::new();
    let rows_lc: Vec<(Uuid, Uuid, String, String, DateTime<Utc>, Vec<Uuid>)> = sqlx::query_as(
        "SELECT DISTINCT ON (c.task_id) c.task_id, c.id, left(c.body, 120), u.name, c.created_at, c.mentioned_user_ids
         FROM task_comments c JOIN users u ON u.id = c.author_id
         WHERE c.task_id = ANY($1) ORDER BY c.task_id, c.created_at DESC",
    )
    .bind(&ids)
    .fetch_all(db)
    .await?;
    for (task_id, id, body, author_name, created_at, mentioned) in rows_lc {
        last_comment.insert(
            task_id,
            json!({ "id": id, "body": body, "authorName": author_name, "createdAt": created_at, "mentionedUserIds": mentioned }),
        );
    }

    let attachment_counts: HashMap<Uuid, i64> = sqlx::query_as::<_, (Uuid, i64)>(
        "SELECT task_id, count(*) FROM task_attachments WHERE task_id = ANY($1) GROUP BY task_id",
    )
    .bind(&ids)
    .fetch_all(db)
    .await?
    .into_iter()
    .collect();

    let mut out = Vec::with_capacity(rows.len());
    for r in rows {
        let list = checklist.remove(&r.id).unwrap_or_default();
        let done = list.iter().filter(|c| c["isDone"] == json!(true)).count();
        let (comment_count, mentioned) = comment_stats.remove(&r.id).unwrap_or_default();
        let mut v = json!({
            "id": r.id,
            "organizationId": r.organization_id,
            "number": r.number,
            "title": r.title,
            "description": r.description,
            "status": r.status,
            "priority": r.priority,
            "progress": r.progress,
            "dueAt": r.due_at,
            "version": r.version,
            "project": r.project_name.map(|name| json!({ "id": r.project_id, "name": name })),
            "creator": { "id": r.creator_id, "name": r.creator_name },
            "assignees": assignees.remove(&r.id).unwrap_or_default(),
            "checklistTotal": list.len(),
            "checklistDone": done,
            "checklist": list,
            "labels": labels.remove(&r.id).unwrap_or_default(),
            "commentCount": comment_count,
            "attachmentCount": attachment_counts.get(&r.id).copied().unwrap_or(0),
            "lastComment": last_comment.remove(&r.id),
            "mentionedUserIds": mentioned,
            "completedAt": r.completed_at,
            "createdAt": r.created_at,
            "updatedAt": r.updated_at,
        });
        if with_details {
            v["comments"] = Value::Array(task_extras::comments_for(db, r.id).await?);
            v["attachments"] = Value::Array(task_extras::attachments_for(db, r.id).await?);
        }
        out.push(v);
    }
    Ok(out)
}

async fn fetch_view(db: &PgPool, org_id: Uuid, id: Uuid) -> ApiResult<Value> {
    let sql = format!("{TASK_SELECT} AND t.id = $2");
    let row = sqlx::query_as::<_, TaskRow>(&sql)
        .bind(org_id)
        .bind(id)
        .fetch_optional(db)
        .await?
        .ok_or_else(task_not_found)?;
    Ok(present(db, vec![row], true).await?.remove(0))
}

pub fn task_not_found() -> AppError {
    AppError::not_found(
        "TASK_NOT_FOUND",
        "Task không tồn tại hoặc không thuộc team hiện tại",
    )
}

/// Minimal facts about a live task in the caller's team.
pub struct TaskRef {
    pub id: Uuid,
    pub number: i32,
    pub title: String,
    pub creator_id: Uuid,
}

pub async fn find_task(db: &PgPool, org_id: Uuid, id: Uuid) -> ApiResult<TaskRef> {
    let row: Option<(Uuid, i32, String, Uuid)> = sqlx::query_as(
        "SELECT id, number, title, creator_id FROM tasks WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL",
    )
    .bind(id)
    .bind(org_id)
    .fetch_optional(db)
    .await?;
    let (id, number, title, creator_id) = row.ok_or_else(task_not_found)?;
    Ok(TaskRef {
        id,
        number,
        title,
        creator_id,
    })
}

pub async fn assignee_ids(db: &PgPool, task_id: Uuid) -> ApiResult<Vec<Uuid>> {
    Ok(
        sqlx::query_scalar("SELECT user_id FROM task_assignees WHERE task_id = $1")
            .bind(task_id)
            .fetch_all(db)
            .await?,
    )
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ListQuery {
    status: Option<String>,
    project_id: Option<Uuid>,
    assignee_id: Option<Uuid>,
    /// Only tasks assigned to the caller.
    mine: Option<bool>,
    search: Option<String>,
    limit: Option<i64>,
}

async fn list(
    State(state): State<AppState>,
    ctx: OrgCtx,
    ApiQuery(q): ApiQuery<ListQuery>,
) -> ApiResult<Data<Value>> {
    if let Some(s) = &q.status {
        if !STATUSES.contains(&s.as_str()) {
            return Err(AppError::validation("Trạng thái không hợp lệ"));
        }
    }
    let assignee = if q.mine.unwrap_or(false) {
        Some(ctx.user.id)
    } else {
        q.assignee_id
    };
    let search = q
        .search
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| format!("%{}%", escape_like(s)));
    let limit = q.limit.unwrap_or(200).clamp(1, 500);
    let sql = format!(
        "{TASK_SELECT}
           AND ($2::text IS NULL OR t.status = $2)
           AND ($3::uuid IS NULL OR t.project_id = $3)
           AND ($4::uuid IS NULL OR EXISTS (SELECT 1 FROM task_assignees a WHERE a.task_id = t.id AND a.user_id = $4))
           AND ($5::text IS NULL OR t.title ILIKE $5 OR t.description ILIKE $5)
         ORDER BY t.created_at DESC, t.id DESC LIMIT $6"
    );
    let rows = sqlx::query_as::<_, TaskRow>(&sql)
        .bind(ctx.org_id)
        .bind(q.status)
        .bind(q.project_id)
        .bind(assignee)
        .bind(search)
        .bind(limit)
        .fetch_all(&state.db)
        .await?;
    Ok(Data(
        json!({ "items": present(&state.db, rows, false).await? }),
    ))
}

async fn get_one(
    State(state): State<AppState>,
    ctx: OrgCtx,
    ApiPath(id): ApiPath<Uuid>,
) -> ApiResult<Data<Value>> {
    Ok(Data(fetch_view(&state.db, ctx.org_id, id).await?))
}

async fn validate_assignees(db: &PgPool, org_id: Uuid, ids: &[Uuid]) -> ApiResult<Vec<Uuid>> {
    let unique: Vec<Uuid> = {
        let mut seen = HashSet::new();
        ids.iter().copied().filter(|id| seen.insert(*id)).collect()
    };
    if unique.len() > MAX_ASSIGNEES {
        return Err(AppError::validation(format!(
            "Tối đa {MAX_ASSIGNEES} người phụ trách"
        )));
    }
    let count: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM organization_members WHERE organization_id = $1 AND status = 'ACTIVE' AND user_id = ANY($2)",
    )
    .bind(org_id)
    .bind(&unique)
    .fetch_one(db)
    .await?;
    if count as usize != unique.len() {
        return Err(AppError::bad_request(
            "INVALID_ASSIGNEE",
            "Người được giao phải là thành viên đang hoạt động của team",
        ));
    }
    Ok(unique)
}

async fn validate_project(db: &PgPool, org_id: Uuid, project_id: Uuid) -> ApiResult<()> {
    let ok: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM projects WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL)",
    )
    .bind(project_id)
    .bind(org_id)
    .fetch_one(db)
    .await?;
    if ok {
        Ok(())
    } else {
        Err(AppError::bad_request(
            "INVALID_PROJECT",
            "Dự án không tồn tại trong team hiện tại",
        ))
    }
}

fn check_choice(value: &Option<String>, allowed: &[&str], field: &str) -> ApiResult<()> {
    match value {
        Some(v) if !allowed.contains(&v.as_str()) => {
            Err(AppError::validation(format!("{field} không hợp lệ")))
        }
        _ => Ok(()),
    }
}

fn assigned_notification(
    ctx: &OrgCtx,
    task_id: Uuid,
    number: i32,
    title: &str,
    user_id: Uuid,
) -> NewNotification {
    NewNotification {
        org_id: ctx.org_id,
        user_id,
        kind: "task.assigned",
        title: format!("Bạn được giao: {title}"),
        body: format!("{} đã giao task #{number} cho bạn", ctx.user.name),
        payload: json!({ "taskId": task_id }),
        dedupe_key: format!("task.assigned:{task_id}:{user_id}:{}", Uuid::new_v4()),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateBody {
    title: String,
    description: Option<String>,
    priority: Option<String>,
    status: Option<String>,
    due_at: Option<DateTime<Utc>>,
    #[serde(default)]
    assignee_ids: Vec<Uuid>,
    project_id: Option<Uuid>,
}

async fn create(
    State(state): State<AppState>,
    ctx: OrgCtx,
    ApiJson(body): ApiJson<CreateBody>,
) -> ApiResult<Data<Value>> {
    let title = require_text(&body.title, "Tiêu đề", 1, 300)?;
    let description = optional_text(body.description.as_deref(), "Mô tả", 10_000)?;
    check_choice(&body.priority, &PRIORITIES, "Độ ưu tiên")?;
    check_choice(&body.status, &STATUSES, "Trạng thái")?;
    let assignees = validate_assignees(&state.db, ctx.org_id, &body.assignee_ids).await?;
    if let Some(p) = body.project_id {
        validate_project(&state.db, ctx.org_id, p).await?;
    }

    let mut tx = state.db.begin().await?;
    let number: i32 = sqlx::query_scalar(
        "UPDATE organizations SET task_seq = task_seq + 1 WHERE id = $1 RETURNING task_seq",
    )
    .bind(ctx.org_id)
    .fetch_one(&mut *tx)
    .await?;
    let status = body.status.unwrap_or_else(|| "NEW".into());
    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO tasks (organization_id, number, project_id, title, description, status, priority, progress, due_at, creator_id, completed_at)
         VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7, 'P3'), CASE WHEN $6 = 'DONE' THEN 100 ELSE 0 END, $8, $9,
                 CASE WHEN $6 = 'DONE' THEN now() END)
         RETURNING id",
    )
    .bind(ctx.org_id)
    .bind(number)
    .bind(body.project_id)
    .bind(&title)
    .bind(description)
    .bind(&status)
    .bind(body.priority)
    .bind(body.due_at)
    .bind(ctx.user.id)
    .fetch_one(&mut *tx)
    .await?;
    for user_id in &assignees {
        sqlx::query("INSERT INTO task_assignees (task_id, user_id) VALUES ($1, $2)")
            .bind(id)
            .bind(user_id)
            .execute(&mut *tx)
            .await?;
        if *user_id != ctx.user.id {
            notify::create(
                &mut *tx,
                assigned_notification(&ctx, id, number, &title, *user_id),
            )
            .await?;
        }
    }
    tx.commit().await?;
    Ok(Data(fetch_view(&state.db, ctx.org_id, id).await?))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateBody {
    version: i32,
    title: Option<String>,
    #[serde(default, deserialize_with = "double_option")]
    description: Option<Option<String>>,
    status: Option<String>,
    priority: Option<String>,
    progress: Option<i32>,
    #[serde(default, deserialize_with = "double_option")]
    due_at: Option<Option<DateTime<Utc>>>,
    #[serde(default, deserialize_with = "double_option")]
    project_id: Option<Option<Uuid>>,
    assignee_ids: Option<Vec<Uuid>>,
}

async fn update(
    State(state): State<AppState>,
    ctx: OrgCtx,
    ApiPath(id): ApiPath<Uuid>,
    ApiJson(body): ApiJson<UpdateBody>,
) -> ApiResult<Data<Value>> {
    let task = find_task(&state.db, ctx.org_id, id).await?;
    let title = body
        .title
        .as_deref()
        .map(|t| require_text(t, "Tiêu đề", 1, 300))
        .transpose()?;
    let description = match &body.description {
        None => None,
        Some(d) => Some(optional_text(d.as_deref(), "Mô tả", 10_000)?),
    };
    check_choice(&body.status, &STATUSES, "Trạng thái")?;
    check_choice(&body.priority, &PRIORITIES, "Độ ưu tiên")?;
    if body.progress.is_some_and(|p| !(0..=100).contains(&p)) {
        return Err(AppError::validation("Tiến độ phải từ 0 đến 100"));
    }
    if let Some(Some(p)) = body.project_id {
        validate_project(&state.db, ctx.org_id, p).await?;
    }
    let assignees = match &body.assignee_ids {
        Some(ids) => Some(validate_assignees(&state.db, ctx.org_id, ids).await?),
        None => None,
    };

    let mut tx = state.db.begin().await?;
    let previous_status: Option<String> = sqlx::query_scalar(
        "UPDATE tasks t SET
            title = COALESCE($4, t.title),
            description = CASE WHEN $5 THEN $6 ELSE t.description END,
            status = COALESCE($7, t.status),
            priority = COALESCE($8, t.priority),
            progress = CASE WHEN COALESCE($7, t.status) = 'DONE' THEN 100 ELSE COALESCE($9, t.progress) END,
            due_at = CASE WHEN $10 THEN $11 ELSE t.due_at END,
            project_id = CASE WHEN $12 THEN $13 ELSE t.project_id END,
            completed_at = CASE
                WHEN COALESCE($7, t.status) <> 'DONE' THEN NULL
                WHEN t.status = 'DONE' THEN t.completed_at
                ELSE now() END,
            version = t.version + 1,
            updated_at = now()
         FROM tasks old
         WHERE t.id = $1 AND t.organization_id = $2 AND t.deleted_at IS NULL AND t.version = $3 AND old.id = t.id
         RETURNING old.status",
    )
    .bind(id)
    .bind(ctx.org_id)
    .bind(body.version)
    .bind(&title)
    .bind(description.is_some())
    .bind(description.flatten())
    .bind(&body.status)
    .bind(&body.priority)
    .bind(body.progress)
    .bind(body.due_at.is_some())
    .bind(body.due_at.flatten())
    .bind(body.project_id.is_some())
    .bind(body.project_id.flatten())
    .fetch_optional(&mut *tx)
    .await?;
    let Some(previous_status) = previous_status else {
        return Err(AppError::conflict(
            "TASK_VERSION_CONFLICT",
            "Task vừa được người khác cập nhật, hãy tải lại rồi thử lại",
        ));
    };

    let title = title.unwrap_or(task.title);
    if let Some(new_ids) = assignees {
        let old: HashSet<Uuid> =
            sqlx::query_scalar("SELECT user_id FROM task_assignees WHERE task_id = $1")
                .bind(id)
                .fetch_all(&mut *tx)
                .await?
                .into_iter()
                .collect();
        sqlx::query("DELETE FROM task_assignees WHERE task_id = $1 AND NOT (user_id = ANY($2))")
            .bind(id)
            .bind(&new_ids)
            .execute(&mut *tx)
            .await?;
        for user_id in new_ids.iter().filter(|u| !old.contains(u)) {
            sqlx::query("INSERT INTO task_assignees (task_id, user_id) VALUES ($1, $2)")
                .bind(id)
                .bind(user_id)
                .execute(&mut *tx)
                .await?;
            if *user_id != ctx.user.id {
                notify::create(
                    &mut *tx,
                    assigned_notification(&ctx, id, task.number, &title, *user_id),
                )
                .await?;
            }
        }
    }

    if let Some(status) = body.status.as_deref().filter(|s| *s != previous_status) {
        let message = match status {
            "REVIEW" => Some((
                "task.review",
                format!("Cần duyệt: {title}"),
                "chuyển sang chờ duyệt",
            )),
            "DONE" => Some((
                "task.done",
                format!("Đã xong: {title}"),
                "đánh dấu hoàn thành",
            )),
            _ => None,
        };
        if let Some((kind, heading, verb)) = message {
            if task.creator_id != ctx.user.id {
                notify::create(
                    &mut *tx,
                    NewNotification {
                        org_id: ctx.org_id,
                        user_id: task.creator_id,
                        kind,
                        title: heading,
                        body: format!("{} đã {verb} task #{}", ctx.user.name, task.number),
                        payload: json!({ "taskId": id }),
                        dedupe_key: format!("{kind}:{id}:{}", Uuid::new_v4()),
                    },
                )
                .await?;
            }
        }
    }
    tx.commit().await?;
    Ok(Data(fetch_view(&state.db, ctx.org_id, id).await?))
}

async fn remove(
    State(state): State<AppState>,
    ctx: OrgCtx,
    ApiPath(id): ApiPath<Uuid>,
) -> ApiResult<Data<Value>> {
    let task = find_task(&state.db, ctx.org_id, id).await?;
    if task.creator_id != ctx.user.id && !ctx.role.is_lead() {
        return Err(AppError::forbidden(
            "ROLE_REQUIRED",
            "Chỉ người tạo task hoặc Admin/Quản lý được xóa task",
        ));
    }
    sqlx::query("UPDATE tasks SET deleted_at = now(), version = version + 1 WHERE id = $1 AND organization_id = $2")
        .bind(id)
        .bind(ctx.org_id)
        .execute(&state.db)
        .await?;
    Ok(Data(json!({ "id": id, "deleted": true })))
}
