use axum::{
    extract::State,
    routing::{get, post},
    Router,
};
use chrono::{DateTime, Utc};
use serde::Deserialize;
use serde_json::{json, Value};
use uuid::Uuid;

use crate::{
    auth::OrgCtx,
    error::{ApiPath, ApiQuery, ApiResult, AppError},
    response::Data,
    state::AppState,
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/notifications", get(list))
        .route("/notifications/read-all", post(read_all))
        .route("/notifications/{id}/read", post(read_one))
}

#[derive(sqlx::FromRow)]
struct Row {
    id: Uuid,
    r#type: String,
    title: String,
    body: String,
    payload: Value,
    read_at: Option<DateTime<Utc>>,
    created_at: DateTime<Utc>,
}

impl Row {
    fn to_json(&self) -> Value {
        json!({
            "id": self.id, "type": self.r#type, "title": self.title, "body": self.body,
            "payload": self.payload, "readAt": self.read_at, "createdAt": self.created_at,
        })
    }
}

#[derive(Deserialize)]
struct ListQuery {
    limit: Option<i64>,
}

async fn list(
    State(state): State<AppState>,
    ctx: OrgCtx,
    ApiQuery(q): ApiQuery<ListQuery>,
) -> ApiResult<Data<Value>> {
    let limit = q.limit.unwrap_or(30).clamp(1, 100);
    let rows = sqlx::query_as::<_, Row>(
        "SELECT id, type, title, body, payload, read_at, created_at FROM notifications
         WHERE organization_id = $1 AND user_id = $2 ORDER BY created_at DESC LIMIT $3",
    )
    .bind(ctx.org_id)
    .bind(ctx.user.id)
    .bind(limit)
    .fetch_all(&state.db)
    .await?;
    let unread: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM notifications WHERE organization_id = $1 AND user_id = $2 AND read_at IS NULL",
    )
    .bind(ctx.org_id)
    .bind(ctx.user.id)
    .fetch_one(&state.db)
    .await?;
    Ok(Data(
        json!({ "items": rows.iter().map(Row::to_json).collect::<Vec<_>>(), "unreadCount": unread }),
    ))
}

async fn read_one(
    State(state): State<AppState>,
    ctx: OrgCtx,
    ApiPath(id): ApiPath<Uuid>,
) -> ApiResult<Data<Value>> {
    let row = sqlx::query_as::<_, Row>(
        "UPDATE notifications SET read_at = COALESCE(read_at, now())
         WHERE id = $1 AND organization_id = $2 AND user_id = $3
         RETURNING id, type, title, body, payload, read_at, created_at",
    )
    .bind(id)
    .bind(ctx.org_id)
    .bind(ctx.user.id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::not_found("NOTIFICATION_NOT_FOUND", "Thông báo không tồn tại"))?;
    Ok(Data(row.to_json()))
}

async fn read_all(State(state): State<AppState>, ctx: OrgCtx) -> ApiResult<Data<Value>> {
    let updated = sqlx::query(
        "UPDATE notifications SET read_at = now() WHERE organization_id = $1 AND user_id = $2 AND read_at IS NULL",
    )
    .bind(ctx.org_id)
    .bind(ctx.user.id)
    .execute(&state.db)
    .await?
    .rows_affected();
    Ok(Data(json!({ "updated": updated })))
}
