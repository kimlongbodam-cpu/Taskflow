use axum::{extract::State, routing::get, Router};
use chrono::{DateTime, Utc};
use serde::Deserialize;
use serde_json::{json, Value};
use uuid::Uuid;

use crate::{
    auth::OrgCtx,
    error::{
        double_option, optional_text, require_text, ApiJson, ApiPath, ApiQuery, ApiResult, AppError,
    },
    response::Data,
    state::AppState,
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/projects", get(list).post(create))
        .route("/projects/{id}", get(get_one).patch(update).delete(remove))
}

const STATUSES: [&str; 3] = ["ACTIVE", "PAUSED", "DONE"];

#[derive(sqlx::FromRow)]
struct Row {
    id: Uuid,
    organization_id: Uuid,
    name: String,
    description: Option<String>,
    status: String,
    due_at: Option<DateTime<Utc>>,
    owner_id: Uuid,
    owner_name: String,
    owner_email: String,
    owner_avatar: Option<String>,
    total: i64,
    done: i64,
    overdue: i64,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

impl Row {
    fn to_json(&self) -> Value {
        let progress = if self.total == 0 {
            0
        } else {
            (self.done * 100 + self.total / 2) / self.total
        };
        json!({
            "id": self.id,
            "organizationId": self.organization_id,
            "name": self.name,
            "description": self.description,
            "status": self.status,
            "dueAt": self.due_at,
            "progress": progress,
            "owner": { "id": self.owner_id, "name": self.owner_name, "email": self.owner_email, "avatar": self.owner_avatar },
            "taskStats": { "total": self.total, "done": self.done, "open": self.total - self.done, "overdue": self.overdue },
            "createdAt": self.created_at,
            "updatedAt": self.updated_at,
        })
    }
}

const SELECT: &str =
    "SELECT p.id, p.organization_id, p.name, p.description, p.status, p.due_at, p.owner_id,
        u.name AS owner_name, u.email AS owner_email, u.avatar AS owner_avatar,
        count(t.id) AS total,
        count(t.id) FILTER (WHERE t.status = 'DONE') AS done,
        count(t.id) FILTER (WHERE t.status <> 'DONE' AND t.due_at < now()) AS overdue,
        p.created_at, p.updated_at
     FROM projects p
     JOIN users u ON u.id = p.owner_id
     LEFT JOIN tasks t ON t.project_id = p.id AND t.deleted_at IS NULL
     WHERE p.organization_id = $1 AND p.deleted_at IS NULL";

const GROUP: &str = " GROUP BY p.id, u.id";

#[derive(Deserialize)]
struct ListQuery {
    status: Option<String>,
    search: Option<String>,
    limit: Option<i64>,
}

async fn list(
    State(state): State<AppState>,
    ctx: OrgCtx,
    ApiQuery(q): ApiQuery<ListQuery>,
) -> ApiResult<Data<Value>> {
    let limit = q.limit.unwrap_or(100).clamp(1, 200);
    let search = q
        .search
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| format!("%{}%", escape_like(s)));
    let sql = format!(
        "{SELECT} AND ($2::text IS NULL OR p.status = $2) AND ($3::text IS NULL OR p.name ILIKE $3){GROUP}
         ORDER BY (p.status = 'DONE'), p.due_at NULLS LAST, p.created_at DESC LIMIT $4"
    );
    let rows = sqlx::query_as::<_, Row>(&sql)
        .bind(ctx.org_id)
        .bind(q.status)
        .bind(search)
        .bind(limit)
        .fetch_all(&state.db)
        .await?;
    Ok(Data(
        json!({ "items": rows.iter().map(Row::to_json).collect::<Vec<_>>() }),
    ))
}

pub fn escape_like(s: &str) -> String {
    s.replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_")
}

async fn fetch(state: &AppState, org_id: Uuid, id: Uuid) -> ApiResult<Row> {
    let sql = format!("{SELECT} AND p.id = $2{GROUP}");
    sqlx::query_as::<_, Row>(&sql)
        .bind(org_id)
        .bind(id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::not_found("PROJECT_NOT_FOUND", "Dự án không tồn tại"))
}

async fn get_one(
    State(state): State<AppState>,
    ctx: OrgCtx,
    ApiPath(id): ApiPath<Uuid>,
) -> ApiResult<Data<Value>> {
    Ok(Data(fetch(&state, ctx.org_id, id).await?.to_json()))
}

async fn assert_member(state: &AppState, org_id: Uuid, user_id: Uuid) -> ApiResult<()> {
    let ok: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM organization_members WHERE organization_id = $1 AND user_id = $2 AND status = 'ACTIVE')",
    )
    .bind(org_id)
    .bind(user_id)
    .fetch_one(&state.db)
    .await?;
    if ok {
        Ok(())
    } else {
        Err(AppError::bad_request(
            "INVALID_OWNER",
            "Người phụ trách phải là thành viên đang hoạt động của team",
        ))
    }
}

fn check_status(status: &Option<String>) -> ApiResult<()> {
    match status {
        Some(s) if !STATUSES.contains(&s.as_str()) => {
            Err(AppError::validation("Trạng thái dự án không hợp lệ"))
        }
        _ => Ok(()),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateBody {
    name: String,
    description: Option<String>,
    owner_id: Option<Uuid>,
    due_at: Option<DateTime<Utc>>,
    status: Option<String>,
}

async fn create(
    State(state): State<AppState>,
    ctx: OrgCtx,
    ApiJson(body): ApiJson<CreateBody>,
) -> ApiResult<Data<Value>> {
    ctx.require_lead()?;
    let name = require_text(&body.name, "Tên dự án", 2, 200)?;
    let description = optional_text(body.description.as_deref(), "Mô tả", 4000)?;
    check_status(&body.status)?;
    let owner = body.owner_id.unwrap_or(ctx.user.id);
    assert_member(&state, ctx.org_id, owner).await?;
    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO projects (organization_id, name, description, status, due_at, owner_id)
         VALUES ($1, $2, $3, COALESCE($4, 'ACTIVE'), $5, $6) RETURNING id",
    )
    .bind(ctx.org_id)
    .bind(name)
    .bind(description)
    .bind(body.status)
    .bind(body.due_at)
    .bind(owner)
    .fetch_one(&state.db)
    .await?;
    Ok(Data(fetch(&state, ctx.org_id, id).await?.to_json()))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateBody {
    name: Option<String>,
    #[serde(default, deserialize_with = "double_option")]
    description: Option<Option<String>>,
    owner_id: Option<Uuid>,
    #[serde(default, deserialize_with = "double_option")]
    due_at: Option<Option<DateTime<Utc>>>,
    status: Option<String>,
}

async fn update(
    State(state): State<AppState>,
    ctx: OrgCtx,
    ApiPath(id): ApiPath<Uuid>,
    ApiJson(body): ApiJson<UpdateBody>,
) -> ApiResult<Data<Value>> {
    ctx.require_lead()?;
    fetch(&state, ctx.org_id, id).await?;
    let name = body
        .name
        .as_deref()
        .map(|n| require_text(n, "Tên dự án", 2, 200))
        .transpose()?;
    let description = match &body.description {
        None => None,
        Some(d) => Some(optional_text(d.as_deref(), "Mô tả", 4000)?),
    };
    check_status(&body.status)?;
    if let Some(owner) = body.owner_id {
        assert_member(&state, ctx.org_id, owner).await?;
    }
    sqlx::query(
        "UPDATE projects SET
            name = COALESCE($3, name),
            description = CASE WHEN $4 THEN $5 ELSE description END,
            owner_id = COALESCE($6, owner_id),
            due_at = CASE WHEN $7 THEN $8 ELSE due_at END,
            status = COALESCE($9, status),
            updated_at = now()
         WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL",
    )
    .bind(id)
    .bind(ctx.org_id)
    .bind(name)
    .bind(description.is_some())
    .bind(description.flatten())
    .bind(body.owner_id)
    .bind(body.due_at.is_some())
    .bind(body.due_at.flatten())
    .bind(body.status)
    .execute(&state.db)
    .await?;
    Ok(Data(fetch(&state, ctx.org_id, id).await?.to_json()))
}

async fn remove(
    State(state): State<AppState>,
    ctx: OrgCtx,
    ApiPath(id): ApiPath<Uuid>,
) -> ApiResult<Data<Value>> {
    ctx.require_lead()?;
    let mut tx = state.db.begin().await?;
    let done = sqlx::query("UPDATE projects SET deleted_at = now() WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL")
        .bind(id)
        .bind(ctx.org_id)
        .execute(&mut *tx)
        .await?
        .rows_affected();
    if done == 0 {
        return Err(AppError::not_found(
            "PROJECT_NOT_FOUND",
            "Dự án không tồn tại",
        ));
    }
    // Tasks stay; they simply no longer belong to a project.
    sqlx::query("UPDATE tasks SET project_id = NULL, version = version + 1, updated_at = now() WHERE project_id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(Data(json!({ "id": id, "deleted": true })))
}
