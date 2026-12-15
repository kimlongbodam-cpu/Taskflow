//! In-app notifications and the background job that reminds assignees
//! about tasks that are due soon or overdue.

use std::time::Duration;

use serde_json::Value;
use sqlx::{PgExecutor, PgPool};
use uuid::Uuid;

pub struct NewNotification {
    pub org_id: Uuid,
    pub user_id: Uuid,
    pub kind: &'static str,
    pub title: String,
    pub body: String,
    pub payload: Value,
    /// Same key within a team ⇒ the notification is only stored once.
    pub dedupe_key: String,
}

pub async fn create<'e>(db: impl PgExecutor<'e>, n: NewNotification) -> sqlx::Result<()> {
    sqlx::query(
        "INSERT INTO notifications (organization_id, user_id, type, title, body, payload, dedupe_key)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (organization_id, dedupe_key) DO NOTHING",
    )
    .bind(n.org_id)
    .bind(n.user_id)
    .bind(n.kind)
    .bind(n.title)
    .bind(n.body)
    .bind(n.payload)
    .bind(n.dedupe_key)
    .execute(db)
    .await?;
    Ok(())
}

/// How far ahead a task counts as "due soon".
pub const DUE_SOON_WINDOW_HOURS: i32 = 24;

/// One reminder pass. Returns how many notifications were created.
///
/// * due soon: once per (task, assignee, deadline) — moving the deadline re-arms it.
/// * overdue: once per (task, assignee, local calendar day) until the task is done.
pub async fn run_reminders(db: &PgPool) -> sqlx::Result<u64> {
    let due_soon = sqlx::query(
        "INSERT INTO notifications (organization_id, user_id, type, title, body, payload, dedupe_key)
         SELECT t.organization_id, a.user_id, 'task.due_soon',
                'Sắp đến hạn: ' || t.title,
                'Task #' || t.number || ' đến hạn lúc ' || to_char(t.due_at AT TIME ZONE o.timezone, 'HH24:MI DD/MM'),
                jsonb_build_object('taskId', t.id, 'dueAt', t.due_at),
                'task.due_soon:' || t.id || ':' || a.user_id || ':' || floor(extract(epoch FROM t.due_at))::bigint
         FROM tasks t
         JOIN organizations o ON o.id = t.organization_id
         JOIN task_assignees a ON a.task_id = t.id
         JOIN organization_members m ON m.organization_id = t.organization_id AND m.user_id = a.user_id AND m.status = 'ACTIVE'
         WHERE t.deleted_at IS NULL AND t.status <> 'DONE'
           AND t.due_at > now() AND t.due_at <= now() + make_interval(hours => $1)
         ON CONFLICT (organization_id, dedupe_key) DO NOTHING",
    )
    .bind(DUE_SOON_WINDOW_HOURS)
    .execute(db)
    .await?
    .rows_affected();

    let overdue = sqlx::query(
        "INSERT INTO notifications (organization_id, user_id, type, title, body, payload, dedupe_key)
         SELECT t.organization_id, a.user_id, 'task.overdue',
                'Quá hạn: ' || t.title,
                'Task #' || t.number || ' đã quá hạn từ ' || to_char(t.due_at AT TIME ZONE o.timezone, 'HH24:MI DD/MM'),
                jsonb_build_object('taskId', t.id, 'dueAt', t.due_at),
                'task.overdue:' || t.id || ':' || a.user_id || ':' || to_char(now() AT TIME ZONE o.timezone, 'YYYY-MM-DD')
         FROM tasks t
         JOIN organizations o ON o.id = t.organization_id
         JOIN task_assignees a ON a.task_id = t.id
         JOIN organization_members m ON m.organization_id = t.organization_id AND m.user_id = a.user_id AND m.status = 'ACTIVE'
         WHERE t.deleted_at IS NULL AND t.status <> 'DONE' AND t.due_at <= now()
         ON CONFLICT (organization_id, dedupe_key) DO NOTHING",
    )
    .execute(db)
    .await?
    .rows_affected();

    Ok(due_soon + overdue)
}

pub fn spawn_reminder_job(db: PgPool, every: Duration) {
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(every);
        tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            tick.tick().await;
            match run_reminders(&db).await {
                Ok(0) => {}
                Ok(n) => tracing::info!("reminder job created {n} notification(s)"),
                Err(e) => tracing::error!("reminder job failed: {e}"),
            }
        }
    });
}
