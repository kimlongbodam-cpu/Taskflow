use axum::{
    extract::State,
    routing::{get, patch},
    Router,
};
use chrono::{DateTime, Utc};
use rand::{distributions::Alphanumeric, Rng};
use serde::Deserialize;
use serde_json::{json, Value};
use uuid::Uuid;

use crate::{
    auth::{AuthUser, OrgCtx, Role},
    error::{require_text, ApiJson, ApiPath, ApiQuery, ApiResult, AppError},
    notify,
    response::Data,
    state::AppState,
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/me", get(me))
        .route("/organizations", get(organizations))
        .route(
            "/organization",
            get(current_organization).patch(update_organization),
        )
        .route("/members", get(list_members).post(invite_member))
        .route("/members/{user_id}", patch(update_member))
}

#[derive(sqlx::FromRow)]
struct MembershipRow {
    role: String,
    status: String,
    joined_at: DateTime<Utc>,
    id: Uuid,
    name: String,
    slug: String,
    timezone: String,
    org_status: String,
}

async fn me(State(state): State<AppState>, user: AuthUser) -> ApiResult<Data<Value>> {
    let rows = sqlx::query_as::<_, MembershipRow>(
        "SELECT m.role, m.status, m.joined_at, o.id, o.name, o.slug, o.timezone, o.status AS org_status
         FROM organization_members m JOIN organizations o ON o.id = m.organization_id
         WHERE m.user_id = $1 ORDER BY m.joined_at",
    )
    .bind(user.id)
    .fetch_all(&state.db)
    .await?;
    let memberships: Vec<Value> = rows
        .into_iter()
        .map(|r| {
            json!({
                "role": r.role,
                "status": r.status,
                "joinedAt": r.joined_at,
                "organization": { "id": r.id, "name": r.name, "slug": r.slug, "timezone": r.timezone, "status": r.org_status },
            })
        })
        .collect();
    Ok(Data(
        json!({ "id": user.id, "email": user.email, "name": user.name, "memberships": memberships }),
    ))
}

async fn organizations(State(state): State<AppState>, user: AuthUser) -> ApiResult<Data<Value>> {
    let rows = sqlx::query_as::<_, MembershipRow>(
        "SELECT m.role, m.status, m.joined_at, o.id, o.name, o.slug, o.timezone, o.status AS org_status
         FROM organization_members m JOIN organizations o ON o.id = m.organization_id
         WHERE m.user_id = $1 AND m.status = 'ACTIVE' AND o.status = 'ACTIVE' ORDER BY m.joined_at",
    )
    .bind(user.id)
    .fetch_all(&state.db)
    .await?;
    Ok(Data(Value::Array(
        rows.into_iter()
            .map(|r| json!({ "role": r.role, "organization": { "id": r.id, "name": r.name, "slug": r.slug, "timezone": r.timezone } }))
            .collect(),
    )))
}

async fn org_info(state: &AppState, ctx: &OrgCtx) -> ApiResult<Value> {
    let (id, name, slug, timezone, status): (Uuid, String, String, String, String) =
        sqlx::query_as("SELECT id, name, slug, timezone, status FROM organizations WHERE id = $1")
            .bind(ctx.org_id)
            .fetch_one(&state.db)
            .await?;
    Ok(
        json!({ "id": id, "name": name, "slug": slug, "timezone": timezone, "status": status, "role": ctx.role }),
    )
}

async fn current_organization(
    State(state): State<AppState>,
    ctx: OrgCtx,
) -> ApiResult<Data<Value>> {
    Ok(Data(org_info(&state, &ctx).await?))
}

#[derive(Deserialize)]
struct UpdateOrgBody {
    name: Option<String>,
    timezone: Option<String>,
}

async fn update_organization(
    State(state): State<AppState>,
    ctx: OrgCtx,
    ApiJson(body): ApiJson<UpdateOrgBody>,
) -> ApiResult<Data<Value>> {
    ctx.require_admin()?;
    let name = body
        .name
        .as_deref()
        .map(|n| require_text(n, "Tên tổ chức", 2, 200))
        .transpose()?;
    let timezone = body
        .timezone
        .as_deref()
        .map(|t| require_text(t, "Múi giờ", 2, 80))
        .transpose()?;
    if let Some(tz) = &timezone {
        // Let Postgres validate the zone name so reminder times are computed correctly.
        sqlx::query("SELECT now() AT TIME ZONE $1")
            .bind(tz)
            .execute(&state.db)
            .await
            .map_err(|_| AppError::validation("Múi giờ không hợp lệ (ví dụ: Asia/Ho_Chi_Minh)"))?;
    }
    sqlx::query("UPDATE organizations SET name = COALESCE($2, name), timezone = COALESCE($3, timezone) WHERE id = $1")
        .bind(ctx.org_id)
        .bind(name)
        .bind(timezone)
        .execute(&state.db)
        .await?;
    Ok(Data(org_info(&state, &ctx).await?))
}

#[derive(sqlx::FromRow)]
struct MemberRow {
    id: Uuid,
    name: String,
    email: String,
    avatar: Option<String>,
    role: String,
    status: String,
    joined_at: DateTime<Utc>,
}

impl MemberRow {
    fn to_json(&self) -> Value {
        json!({
            "id": self.id, "name": self.name, "email": self.email, "avatar": self.avatar,
            "role": self.role, "status": self.status, "joinedAt": self.joined_at,
        })
    }
}

const MEMBER_SELECT: &str = "SELECT u.id, u.name, u.email, u.avatar, m.role, m.status, m.joined_at
     FROM organization_members m JOIN users u ON u.id = m.user_id
     WHERE m.organization_id = $1";

#[derive(Deserialize)]
struct MembersQuery {
    status: Option<String>,
}

async fn list_members(
    State(state): State<AppState>,
    ctx: OrgCtx,
    ApiQuery(q): ApiQuery<MembersQuery>,
) -> ApiResult<Data<Value>> {
    let sql = format!("{MEMBER_SELECT} AND ($2::text IS NULL OR m.status = $2) ORDER BY u.name");
    let rows = sqlx::query_as::<_, MemberRow>(&sql)
        .bind(ctx.org_id)
        .bind(q.status)
        .fetch_all(&state.db)
        .await?;
    Ok(Data(Value::Array(
        rows.iter().map(MemberRow::to_json).collect(),
    )))
}

async fn fetch_member(
    state: &AppState,
    org_id: Uuid,
    user_id: Uuid,
) -> ApiResult<Option<MemberRow>> {
    let sql = format!("{MEMBER_SELECT} AND m.user_id = $2");
    Ok(sqlx::query_as::<_, MemberRow>(&sql)
        .bind(org_id)
        .bind(user_id)
        .fetch_optional(&state.db)
        .await?)
}

#[derive(Deserialize)]
struct InviteBody {
    email: String,
    name: String,
    role: Option<Role>,
}

fn temporary_password() -> String {
    let core: String = rand::thread_rng()
        .sample_iter(&Alphanumeric)
        .take(12)
        .map(char::from)
        .collect();
    format!("Tf-{core}")
}

async fn invite_member(
    State(state): State<AppState>,
    ctx: OrgCtx,
    ApiJson(body): ApiJson<InviteBody>,
) -> ApiResult<Data<Value>> {
    ctx.require_lead()?;
    let email = body.email.trim().to_lowercase();
    if email.len() > 200 || !email.contains('@') || email.starts_with('@') || email.ends_with('@') {
        return Err(AppError::validation("Email không hợp lệ"));
    }
    let name = require_text(&body.name, "Tên", 1, 120)?;
    let role = body.role.unwrap_or(Role::Member);
    if role == Role::Admin && ctx.role != Role::Admin {
        return Err(AppError::forbidden(
            "CANNOT_ASSIGN_ADMIN",
            "Chỉ Admin được mời thành viên với vai trò Admin",
        ));
    }

    let existing: Option<Uuid> = sqlx::query_scalar("SELECT id FROM users WHERE email = $1")
        .bind(&email)
        .fetch_optional(&state.db)
        .await?;

    let mut temp_password = None;
    let user_id = match existing {
        // An existing account keeps its own name: other teams must not be able to rename it.
        Some(id) => id,
        None => {
            let password = temporary_password();
            let to_hash = password.clone();
            let hash =
                tokio::task::spawn_blocking(move || bcrypt::hash(to_hash, bcrypt::DEFAULT_COST))
                    .await
                    .map_err(anyhow::Error::from)?
                    .map_err(anyhow::Error::from)?;
            temp_password = Some(password);
            sqlx::query_scalar(
                "INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING id",
            )
            .bind(&email)
            .bind(&name)
            .bind(hash)
            .fetch_one(&state.db)
            .await?
        }
    };

    if let Some(member) = fetch_member(&state, ctx.org_id, user_id).await? {
        if member.status == "ACTIVE" {
            return Err(AppError::conflict(
                "MEMBER_EXISTS",
                "Người này đã là thành viên của team",
            ));
        }
    }
    sqlx::query(
        "INSERT INTO organization_members (organization_id, user_id, role, status) VALUES ($1, $2, $3, 'ACTIVE')
         ON CONFLICT (organization_id, user_id) DO UPDATE SET role = EXCLUDED.role, status = 'ACTIVE', joined_at = now()",
    )
    .bind(ctx.org_id)
    .bind(user_id)
    .bind(role.as_str())
    .execute(&state.db)
    .await?;

    notify::create(
        &state.db,
        notify::NewNotification {
            org_id: ctx.org_id,
            user_id,
            kind: "member.invited",
            title: "Bạn đã được thêm vào team".into(),
            body: format!("{} đã thêm bạn vào team", ctx.user.name),
            payload: json!({}),
            dedupe_key: format!("member.invited:{user_id}:{}", Uuid::new_v4()),
        },
    )
    .await?;

    let member = fetch_member(&state, ctx.org_id, user_id)
        .await?
        .ok_or_else(AppError::internal)?;
    let mut out = member.to_json();
    if let Some(p) = temp_password {
        out["temporaryPassword"] = json!(p);
    }
    Ok(Data(out))
}

#[derive(Deserialize)]
struct UpdateMemberBody {
    role: Option<Role>,
    status: Option<String>,
}

async fn update_member(
    State(state): State<AppState>,
    ctx: OrgCtx,
    ApiPath(user_id): ApiPath<Uuid>,
    ApiJson(body): ApiJson<UpdateMemberBody>,
) -> ApiResult<Data<Value>> {
    ctx.require_admin()?;
    if let Some(status) = &body.status {
        if status != "ACTIVE" && status != "SUSPENDED" {
            return Err(AppError::validation(
                "Trạng thái phải là ACTIVE hoặc SUSPENDED",
            ));
        }
    }
    let existing = fetch_member(&state, ctx.org_id, user_id)
        .await?
        .ok_or_else(|| AppError::not_found("MEMBER_NOT_FOUND", "Thành viên không tồn tại"))?;

    let mut tx = state.db.begin().await?;
    // Serialize admin changes within the team so the last-admin check cannot race.
    sqlx::query("SELECT id FROM organizations WHERE id = $1 FOR UPDATE")
        .bind(ctx.org_id)
        .execute(&mut *tx)
        .await?;
    let loses_admin = existing.role == "ADMIN"
        && existing.status == "ACTIVE"
        && (body.role.is_some_and(|r| r != Role::Admin)
            || body.status.as_deref() == Some("SUSPENDED"));
    if loses_admin {
        let admins: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM organization_members WHERE organization_id = $1 AND role = 'ADMIN' AND status = 'ACTIVE'",
        )
        .bind(ctx.org_id)
        .fetch_one(&mut *tx)
        .await?;
        if admins <= 1 {
            return Err(AppError::bad_request(
                "LAST_ADMIN",
                "Team phải còn ít nhất một Admin",
            ));
        }
    }
    sqlx::query(
        "UPDATE organization_members SET role = COALESCE($3, role), status = COALESCE($4, status)
         WHERE organization_id = $1 AND user_id = $2",
    )
    .bind(ctx.org_id)
    .bind(user_id)
    .bind(body.role.map(Role::as_str))
    .bind(body.status)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    let member = fetch_member(&state, ctx.org_id, user_id)
        .await?
        .ok_or_else(AppError::internal)?;
    Ok(Data(member.to_json()))
}
