use std::time::Duration;

use axum::{extract::State, routing::post, Router};
use chrono::{Duration as ChronoDuration, Utc};
use serde::Deserialize;
use serde_json::{json, Value};
use uuid::Uuid;

use crate::{
    auth::{hash_token, sign, verify},
    error::{ApiJson, ApiResult, AppError},
    response::Data,
    state::AppState,
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/auth/login", post(login))
        .route("/auth/refresh", post(refresh))
        .route("/auth/logout", post(logout))
}

const LOGIN_MAX_ATTEMPTS: usize = 10;
const LOGIN_WINDOW: Duration = Duration::from_secs(15 * 60);

static DUMMY_HASH: std::sync::LazyLock<String> = std::sync::LazyLock::new(|| {
    bcrypt::hash("timing-equaliser", bcrypt::DEFAULT_COST).unwrap_or_default()
});

#[derive(Deserialize)]
struct LoginBody {
    email: String,
    password: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RefreshBody {
    refresh_token: String,
}

#[derive(sqlx::FromRow)]
struct LoginRow {
    id: Uuid,
    email: String,
    password_hash: String,
    status: String,
}

fn invalid_credentials() -> AppError {
    AppError::unauthorized("INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng")
}

async fn login(
    State(state): State<AppState>,
    ApiJson(body): ApiJson<LoginBody>,
) -> ApiResult<Data<Value>> {
    let email = body.email.trim().to_lowercase();
    if email.is_empty() || body.password.is_empty() {
        return Err(invalid_credentials());
    }
    let limit_key = format!("login:{email}");
    if !state
        .limiter
        .check(&limit_key, LOGIN_MAX_ATTEMPTS, LOGIN_WINDOW)
    {
        return Err(AppError::new(
            axum::http::StatusCode::TOO_MANY_REQUESTS,
            "RATE_LIMITED",
            "Đăng nhập sai quá nhiều lần, vui lòng thử lại sau 15 phút",
        ));
    }

    let row = sqlx::query_as::<_, LoginRow>(
        "SELECT id, email, password_hash, status FROM users WHERE email = $1",
    )
    .bind(&email)
    .fetch_optional(&state.db)
    .await?;

    let Some(user) = row else {
        // Spend comparable time so unknown emails are not distinguishable by timing.
        let _ = tokio::task::spawn_blocking(|| bcrypt::verify("x", &DUMMY_HASH)).await;
        return Err(invalid_credentials());
    };

    let password = body.password.clone();
    let hash = user.password_hash.clone();
    let ok = tokio::task::spawn_blocking(move || bcrypt::verify(password, &hash).unwrap_or(false))
        .await
        .unwrap_or(false);
    if !ok || user.status != "ACTIVE" {
        return Err(invalid_credentials());
    }
    state.limiter.reset(&limit_key);
    Ok(Data(issue_token_pair(&state, user.id, &user.email).await?))
}

async fn refresh(
    State(state): State<AppState>,
    ApiJson(body): ApiJson<RefreshBody>,
) -> ApiResult<Data<Value>> {
    let invalid = || {
        AppError::unauthorized(
            "INVALID_REFRESH_TOKEN",
            "Refresh token không hợp lệ hoặc đã hết hạn",
        )
    };
    let claims = verify(
        &body.refresh_token,
        &state.config.jwt_refresh_secret,
        "refresh",
    )
    .ok_or_else(invalid)?;
    let token_hash = hash_token(&body.refresh_token);

    let mut tx = state.db.begin().await?;
    // Atomically consume the token so two parallel refreshes cannot both succeed.
    let consumed: Option<(Uuid, String)> = sqlx::query_as(
        "UPDATE refresh_tokens rt SET revoked_at = now()
         FROM users u
         WHERE rt.token_hash = $1 AND rt.revoked_at IS NULL AND rt.expires_at > now()
           AND u.id = rt.user_id AND u.status = 'ACTIVE'
         RETURNING u.id, u.email",
    )
    .bind(&token_hash)
    .fetch_optional(&mut *tx)
    .await?;

    let Some((user_id, email)) = consumed else {
        // A validly signed token that was already used: treat as theft and end every session of that user.
        let reused: Option<Uuid> = sqlx::query_scalar(
            "SELECT user_id FROM refresh_tokens WHERE token_hash = $1 AND revoked_at IS NOT NULL",
        )
        .bind(&token_hash)
        .fetch_optional(&mut *tx)
        .await?;
        if let Some(user_id) = reused.filter(|id| *id == claims.sub) {
            sqlx::query("UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL")
                .bind(user_id)
                .execute(&mut *tx)
                .await?;
            tx.commit().await?;
            tracing::warn!(%user_id, "refresh token reuse detected; all sessions revoked");
        }
        return Err(AppError::unauthorized(
            "REFRESH_TOKEN_REVOKED",
            "Phiên đăng nhập đã bị thu hồi, vui lòng đăng nhập lại",
        ));
    };
    tx.commit().await?;
    Ok(Data(issue_token_pair(&state, user_id, &email).await?))
}

async fn logout(
    State(state): State<AppState>,
    ApiJson(body): ApiJson<RefreshBody>,
) -> ApiResult<Data<Value>> {
    sqlx::query(
        "UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL",
    )
    .bind(hash_token(&body.refresh_token))
    .execute(&state.db)
    .await?;
    Ok(Data(json!({ "loggedOut": true })))
}

async fn issue_token_pair(state: &AppState, user_id: Uuid, email: &str) -> ApiResult<Value> {
    let cfg = &state.config;
    let access = sign(
        user_id,
        email,
        "access",
        &cfg.jwt_access_secret,
        cfg.access_ttl_secs,
    )?;
    let refresh = sign(
        user_id,
        email,
        "refresh",
        &cfg.jwt_refresh_secret,
        cfg.refresh_ttl_secs,
    )?;
    sqlx::query("INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)")
        .bind(user_id)
        .bind(hash_token(&refresh))
        .bind(Utc::now() + ChronoDuration::seconds(cfg.refresh_ttl_secs))
        .execute(&state.db)
        .await?;
    Ok(json!({
        "accessToken": access,
        "refreshToken": refresh,
        "expiresIn": cfg.access_ttl_secs,
        "tokenType": "Bearer",
    }))
}
