//! JWT handling and the request extractors that enforce authentication
//! (`AuthUser`) and team membership (`OrgCtx`).

use axum::{extract::FromRequestParts, http::request::Parts};
use chrono::Utc;
use jsonwebtoken::{decode, encode, DecodingKey, EncodingKey, Header, Validation};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::{
    error::{ApiResult, AppError},
    state::AppState,
};

#[derive(Debug, Serialize, Deserialize)]
pub struct Claims {
    pub sub: Uuid,
    pub email: String,
    #[serde(rename = "tokenType")]
    pub token_type: String,
    pub jti: Uuid,
    pub iat: i64,
    pub exp: i64,
}

pub fn sign(
    sub: Uuid,
    email: &str,
    token_type: &str,
    secret: &str,
    ttl_secs: i64,
) -> ApiResult<String> {
    let now = Utc::now().timestamp();
    let claims = Claims {
        sub,
        email: email.to_string(),
        token_type: token_type.to_string(),
        jti: Uuid::new_v4(),
        iat: now,
        exp: now + ttl_secs,
    };
    encode(
        &Header::default(),
        &claims,
        &EncodingKey::from_secret(secret.as_bytes()),
    )
    .map_err(|e| anyhow::anyhow!("jwt encode: {e}").into())
}

pub fn verify(token: &str, secret: &str, token_type: &str) -> Option<Claims> {
    let mut validation = Validation::default();
    validation.leeway = 5;
    let data = decode::<Claims>(
        token,
        &DecodingKey::from_secret(secret.as_bytes()),
        &validation,
    )
    .ok()?;
    (data.claims.token_type == token_type).then_some(data.claims)
}

pub fn hash_token(token: &str) -> String {
    hex::encode(Sha256::digest(token.as_bytes()))
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum Role {
    Admin,
    Manager,
    Member,
}

impl Role {
    pub fn as_str(self) -> &'static str {
        match self {
            Role::Admin => "ADMIN",
            Role::Manager => "MANAGER",
            Role::Member => "MEMBER",
        }
    }
    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "ADMIN" => Some(Role::Admin),
            "MANAGER" => Some(Role::Manager),
            "MEMBER" => Some(Role::Member),
            _ => None,
        }
    }
    pub fn is_lead(self) -> bool {
        matches!(self, Role::Admin | Role::Manager)
    }
}

#[derive(Clone, Debug, Serialize, sqlx::FromRow)]
pub struct AuthUser {
    pub id: Uuid,
    pub email: String,
    pub name: String,
}

impl FromRequestParts<AppState> for AuthUser {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let token = parts
            .headers
            .get("authorization")
            .and_then(|v| v.to_str().ok())
            .and_then(|v| {
                v.strip_prefix("Bearer ")
                    .or_else(|| v.strip_prefix("bearer "))
            })
            .map(str::trim)
            .filter(|t| !t.is_empty())
            .ok_or_else(|| {
                AppError::unauthorized("UNAUTHENTICATED", "Bạn cần đăng nhập để tiếp tục")
            })?;

        let claims = verify(token, &state.config.jwt_access_secret, "access").ok_or_else(|| {
            AppError::unauthorized(
                "UNAUTHENTICATED",
                "Phiên đăng nhập không hợp lệ hoặc đã hết hạn",
            )
        })?;

        sqlx::query_as::<_, AuthUser>(
            "SELECT id, email, name FROM users WHERE id = $1 AND status = 'ACTIVE'",
        )
        .bind(claims.sub)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::unauthorized("UNAUTHENTICATED", "Tài khoản không còn hoạt động"))
    }
}

/// An authenticated user acting inside a team they actively belong to.
#[derive(Clone, Debug)]
pub struct OrgCtx {
    pub user: AuthUser,
    pub org_id: Uuid,
    pub role: Role,
}

impl OrgCtx {
    pub fn require_lead(&self) -> ApiResult<()> {
        if self.role.is_lead() {
            Ok(())
        } else {
            Err(AppError::forbidden(
                "ROLE_REQUIRED",
                "Chỉ Admin hoặc Quản lý được thực hiện hành động này",
            ))
        }
    }
    pub fn require_admin(&self) -> ApiResult<()> {
        if self.role == Role::Admin {
            Ok(())
        } else {
            Err(AppError::forbidden(
                "ROLE_REQUIRED",
                "Chỉ Admin được thực hiện hành động này",
            ))
        }
    }
}

impl FromRequestParts<AppState> for OrgCtx {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let user = AuthUser::from_request_parts(parts, state).await?;
        let org_id = parts
            .headers
            .get("x-organization-id")
            .and_then(|v| v.to_str().ok())
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .ok_or_else(|| {
                AppError::bad_request("ORGANIZATION_REQUIRED", "Thiếu header X-Organization-Id")
            })?;
        let org_id = Uuid::parse_str(org_id).map_err(|_| {
            AppError::forbidden(
                "ORGANIZATION_ACCESS_DENIED",
                "Bạn không có quyền truy cập tổ chức này",
            )
        })?;

        let role: Option<String> = sqlx::query_scalar(
            "SELECT m.role FROM organization_members m
             JOIN organizations o ON o.id = m.organization_id
             WHERE m.organization_id = $1 AND m.user_id = $2
               AND m.status = 'ACTIVE' AND o.status = 'ACTIVE'",
        )
        .bind(org_id)
        .bind(user.id)
        .fetch_optional(&state.db)
        .await?;

        let role = role.as_deref().and_then(Role::parse).ok_or_else(|| {
            AppError::forbidden(
                "ORGANIZATION_ACCESS_DENIED",
                "Bạn không có quyền truy cập tổ chức này",
            )
        })?;
        Ok(OrgCtx { user, org_id, role })
    }
}
