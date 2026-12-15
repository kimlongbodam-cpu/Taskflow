//! In-app notifications and the scheduled reminder pass.

export interface NewNotification {
  orgId: string;
  userId: string;
  type: string;
  title: string;
  body: string;
  payload: Record<string, unknown>;
  /** Same key within a team ⇒ the notification is only stored once. */
  dedupeKey: string;
}

/**
 * One statement that stores any number of notifications (D1 Free allows only 50
 * queries per request, so rows are passed as a single JSON parameter).
 */
export function insertNotifications(db: D1Database, items: NewNotification[]): D1PreparedStatement | null {
  if (items.length === 0) return null;
  const rows = items.map((n) => ({
    id: crypto.randomUUID(),
    org: n.orgId,
    user: n.userId,
    type: n.type,
    title: n.title,
    body: n.body,
    payload: JSON.stringify(n.payload),
    key: n.dedupeKey,
  }));
  // `WHERE true` keeps SQLite from reading ON CONFLICT as a join constraint.
  return db
    .prepare(
      `INSERT INTO notifications (id, organization_id, user_id, type, title, body, payload, dedupe_key)
       SELECT value ->> '$.id', value ->> '$.org', value ->> '$.user', value ->> '$.type',
              value ->> '$.title', value ->> '$.body', value ->> '$.payload', value ->> '$.key'
       FROM json_each(?) WHERE true
       ON CONFLICT (organization_id, dedupe_key) DO NOTHING`,
    )
    .bind(JSON.stringify(rows));
}

/** How far ahead a task counts as "due soon". */
export const DUE_SOON_WINDOW_HOURS = 24;

function zonedParts(iso: string | Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(typeof iso === "string" ? new Date(iso) : iso);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour"), minute: get("minute") };
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** "HH:MM DD/MM" in the team's time zone. */
export function formatShort(iso: string, timeZone: string): string {
  const p = zonedParts(iso, timeZone);
  return `${p.hour}:${p.minute} ${p.day}/${p.month}`;
}

/** "YYYY-MM-DD" of `at` in the team's time zone. */
export function localDay(at: Date, timeZone: string): string {
  const p = zonedParts(at, timeZone);
  return `${p.year}-${p.month}-${p.day}`;
}

interface DueRow {
  id: string;
  organization_id: string;
  number: number;
  title: string;
  due_at: string;
  user_id: string;
  timezone: string;
}

/**
 * One reminder pass. Returns how many notifications were created.
 *
 * - due soon: once per (task, assignee, deadline) — moving the deadline re-arms it.
 * - overdue: once per (task, assignee, local calendar day) until the task is done.
 */
export async function runReminders(db: D1Database, now = new Date()): Promise<number> {
  const horizon = new Date(now.getTime() + DUE_SOON_WINDOW_HOURS * 3_600_000).toISOString();
  const { results } = await db
    .prepare(
      `SELECT t.id, t.organization_id, t.number, t.title, t.due_at, a.user_id, o.timezone
       FROM tasks t
       JOIN organizations o ON o.id = t.organization_id AND o.status = 'ACTIVE'
       JOIN task_assignees a ON a.task_id = t.id
       JOIN organization_members m ON m.organization_id = t.organization_id AND m.user_id = a.user_id AND m.status = 'ACTIVE'
       WHERE t.deleted_at IS NULL AND t.status <> 'DONE' AND t.due_at IS NOT NULL AND t.due_at <= ?`,
    )
    .bind(horizon)
    .all<DueRow>();

  const nowIso = now.toISOString();
  const items: NewNotification[] = results.map((r) => {
    const when = formatShort(r.due_at, r.timezone);
    const base = { orgId: r.organization_id, userId: r.user_id, payload: { taskId: r.id, dueAt: r.due_at } };
    if (r.due_at > nowIso) {
      const epoch = Math.floor(Date.parse(r.due_at) / 1000);
      return {
        ...base,
        type: "task.due_soon",
        title: `Sắp đến hạn: ${r.title}`,
        body: `Task #${r.number} đến hạn lúc ${when}`,
        dedupeKey: `task.due_soon:${r.id}:${r.user_id}:${epoch}`,
      };
    }
    return {
      ...base,
      type: "task.overdue",
      title: `Quá hạn: ${r.title}`,
      body: `Task #${r.number} đã quá hạn từ ${when}`,
      dedupeKey: `task.overdue:${r.id}:${r.user_id}:${localDay(now, r.timezone)}`,
    };
  });

  let created = 0;
  // Keep each JSON parameter comfortably small.
  for (let i = 0; i < items.length; i += 200) {
    const stmt = insertNotifications(db, items.slice(i, i + 200));
    if (stmt) created += (await stmt.run()).meta.changes ?? 0;
  }
  return created;
}

/** Removes data that is no longer useful so the free D1 quota lasts. */
export async function cleanup(db: D1Database, now = new Date()) {
  const nowIso = now.toISOString();
  const dayAgo = new Date(now.getTime() - 86_400_000).toISOString();
  const ninetyDaysAgo = new Date(now.getTime() - 90 * 86_400_000).toISOString();
  await db.batch([
    db.prepare("DELETE FROM login_attempts WHERE attempted_at < ?").bind(dayAgo),
    db.prepare("DELETE FROM refresh_tokens WHERE expires_at < ?").bind(nowIso),
    db.prepare("DELETE FROM notifications WHERE read_at IS NOT NULL AND created_at < ?").bind(ninetyDaysAgo),
  ]);
}
