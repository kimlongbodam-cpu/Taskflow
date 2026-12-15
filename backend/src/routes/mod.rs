pub mod auth;
pub mod notifications;
pub mod org;
pub mod projects;
pub mod task_extras;
pub mod tasks;

use axum::{routing::get, Router};
use serde_json::{json, Value};

use crate::{error::ApiResult, response::Data, state::AppState};

pub fn api() -> Router<AppState> {
    Router::new()
        .route("/health", get(health))
        .merge(auth::router())
        .merge(org::router())
        .merge(projects::router())
        .merge(tasks::router())
        .merge(notifications::router())
}

async fn health(
    axum::extract::State(state): axum::extract::State<AppState>,
) -> ApiResult<Data<Value>> {
    sqlx::query("SELECT 1").execute(&state.db).await?;
    Ok(Data(
        json!({ "status": "ok", "service": "teamflow-api", "timestamp": chrono::Utc::now() }),
    ))
}
