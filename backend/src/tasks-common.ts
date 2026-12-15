//! Task lookups and the API representation shared by task routes.

import { AppError } from "./http";

export const TASK_STATUSES = ["NEW", "DOING", "REVIEW", "DONE"] as const;
export const PRIORITIES = ["P1", "P2", "P3", "P4"] as const;

export const taskNotFound = () =>
  AppError.notFound("TASK_NOT_FOUND", "Task không tồn tại hoặc không thuộc team hiện tại");

/** Minimal facts about a live task in the caller's team. */
export interface TaskRef {
  id: string;
  number: number;
  title: string;
  description: string | null;
  status: string;
  version: number;
  creator_id: string;
}

export async function findTask(db: D1Database, orgId: string, id: string): Promise<TaskRef> {
  const row = await db
    .prepare(
      `SELECT id, number, title, description, status, version, creator_id FROM tasks
       WHERE id = ? AND organization_id = ? AND deleted_at IS NULL`,
    )
    .bind(id, orgId)
    .first<TaskRef>();
  if (!row) throw taskNotFound();
  return row;
}

export interface TaskRow {
  id: string;
  organization_id: string;
  number: number;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  progress: number;
  due_at: string | null;
  version: number;
  project_id: string | null;
  project_name: string | null;
  creator_id: string;
  creator_name: string;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  external_id: string | null;
}

export const TASK_SELECT = `SELECT t.id, t.organization_id, t.number, t.title, t.description, t.status, t.priority,
    t.progress, t.due_at, t.version, t.project_id, p.name AS project_name,
    t.creator_id, c.name AS creator_name, t.completed_at, t.created_at, t.updated_at, t.external_id
  FROM tasks t
  JOIN users c ON c.id = t.creator_id
  LEFT JOIN projects p ON p.id = t.project_id AND p.deleted_at IS NULL
  WHERE t.organization_id = ? AND t.deleted_at IS NULL`;

const parseIds = (raw: string | null | undefined): string[] => {
  try {
    const v = JSON.parse(raw ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};

function group<T extends { task_id: string }>(rows: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const r of rows) {
    const list = map.get(r.task_id);
    if (list) list.push(r);
    else map.set(r.task_id, [r]);
  }
  return map;
}

export async function commentsFor(db: D1Database, taskId: string) {
  const { results } = await db
    .prepare(
      `SELECT c.id, c.body, c.mentioned_user_ids, c.created_at, u.id AS uid, u.name, u.email, u.avatar
       FROM task_comments c JOIN users u ON u.id = c.author_id
       WHERE c.task_id = ? ORDER BY c.created_at`,
    )
    .bind(taskId)
    .all<{
      id: string;
      body: string;
      mentioned_user_ids: string;
      created_at: string;
      uid: string;
      name: string;
      email: string;
      avatar: string | null;
    }>();
  return results.map((r) => ({
    id: r.id,
    body: r.body,
    mentionedUserIds: parseIds(r.mentioned_user_ids),
    createdAt: r.created_at,
    author: { id: r.uid, name: r.name, email: r.email, avatar: r.avatar },
  }));
}

export const downloadUrl = (id: string) => `/api/v1/tasks/attachments/${id}/download`;

export async function attachmentsFor(db: D1Database, taskId: string) {
  const { results } = await db
    .prepare(
      `SELECT a.id, a.file_name, a.mime_type, a.size_bytes, a.created_at, u.id AS uid, u.name AS uname
       FROM task_attachments a JOIN users u ON u.id = a.uploader_id
       WHERE a.task_id = ? ORDER BY a.created_at DESC`,
    )
    .bind(taskId)
    .all<{
      id: string;
      file_name: string;
      mime_type: string;
      size_bytes: number;
      created_at: string;
      uid: string;
      uname: string;
    }>();
  return results.map((r) => ({
    id: r.id,
    fileName: r.file_name,
    mimeType: r.mime_type,
    sizeBytes: r.size_bytes,
    createdAt: r.created_at,
    uploader: { id: r.uid, name: r.uname },
    downloadUrl: downloadUrl(r.id),
  }));
}

/**
 * Builds the API representation for a batch of tasks with a fixed number of
 * queries (one D1 batch), whatever the batch size.
 */
export async function present(db: D1Database, rows: TaskRow[], withDetails: boolean) {
  if (rows.length === 0) return [];
  const ids = JSON.stringify(rows.map((r) => r.id));
  const IN = "(SELECT value FROM json_each(?))";

  const [assigneeRes, checklistRes, labelRes, statRes, lastRes, attachRes] = await db.batch([
    db
      .prepare(
        `SELECT a.task_id, u.id, u.name, u.email, u.avatar, a.assigned_at
         FROM task_assignees a JOIN users u ON u.id = a.user_id
         WHERE a.task_id IN ${IN} ORDER BY u.name`,
      )
      .bind(ids),
    db
      .prepare(
        `SELECT task_id, id, title, is_done, position FROM checklist_items
         WHERE task_id IN ${IN} ORDER BY position, created_at`,
      )
      .bind(ids),
    db
      .prepare(
        `SELECT tl.task_id, l.id, l.name, l.color FROM task_labels tl JOIN labels l ON l.id = tl.label_id
         WHERE tl.task_id IN ${IN} ORDER BY l.name`,
      )
      .bind(ids),
    db
      .prepare(
        `SELECT c.task_id, count(DISTINCT c.id) AS n, json_group_array(DISTINCT m.value) AS mentioned
         FROM task_comments c LEFT JOIN json_each(c.mentioned_user_ids) m
         WHERE c.task_id IN ${IN} GROUP BY c.task_id`,
      )
      .bind(ids),
    db
      .prepare(
        `SELECT task_id, id, body, author_name, created_at, mentioned_user_ids FROM (
           SELECT c.task_id, c.id, substr(c.body, 1, 120) AS body, u.name AS author_name, c.created_at,
                  c.mentioned_user_ids,
                  row_number() OVER (PARTITION BY c.task_id ORDER BY c.created_at DESC, c.id DESC) AS rn
           FROM task_comments c JOIN users u ON u.id = c.author_id
           WHERE c.task_id IN ${IN}
         ) WHERE rn = 1`,
      )
      .bind(ids),
    db.prepare(`SELECT task_id, count(*) AS n FROM task_attachments WHERE task_id IN ${IN} GROUP BY task_id`).bind(ids),
  ]);

  type A = { task_id: string; id: string; name: string; email: string; avatar: string | null; assigned_at: string };
  type C = { task_id: string; id: string; title: string; is_done: number; position: number };
  type L = { task_id: string; id: string; name: string; color: string };
  type S = { task_id: string; n: number; mentioned: string };
  type LC = { task_id: string; id: string; body: string; author_name: string; created_at: string; mentioned_user_ids: string };
  type N = { task_id: string; n: number };

  const assignees = group(assigneeRes.results as A[]);
  const checklist = group(checklistRes.results as C[]);
  const labels = group(labelRes.results as L[]);
  const stats = new Map((statRes.results as S[]).map((s) => [s.task_id, s]));
  const last = new Map((lastRes.results as LC[]).map((s) => [s.task_id, s]));
  const attachments = new Map((attachRes.results as N[]).map((s) => [s.task_id, s.n]));

  const out = [];
  for (const r of rows) {
    const items = (checklist.get(r.id) ?? []).map((i) => ({
      id: i.id,
      title: i.title,
      isDone: i.is_done === 1,
      position: i.position,
    }));
    const stat = stats.get(r.id);
    const lc = last.get(r.id);
    const v: Record<string, unknown> = {
      id: r.id,
      organizationId: r.organization_id,
      number: r.number,
      externalId: r.external_id,
      title: r.title,
      description: r.description,
      status: r.status,
      priority: r.priority,
      progress: r.progress,
      dueAt: r.due_at,
      version: r.version,
      project: r.project_name !== null ? { id: r.project_id, name: r.project_name } : null,
      creator: { id: r.creator_id, name: r.creator_name },
      assignees: (assignees.get(r.id) ?? []).map((a) => ({
        id: a.id,
        name: a.name,
        email: a.email,
        avatar: a.avatar,
        assignedAt: a.assigned_at,
      })),
      checklistTotal: items.length,
      checklistDone: items.filter((i) => i.isDone).length,
      checklist: items,
      labels: (labels.get(r.id) ?? []).map((l) => ({ id: l.id, name: l.name, color: l.color })),
      commentCount: stat?.n ?? 0,
      attachmentCount: attachments.get(r.id) ?? 0,
      lastComment: lc
        ? {
            id: lc.id,
            body: lc.body,
            authorName: lc.author_name,
            createdAt: lc.created_at,
            mentionedUserIds: parseIds(lc.mentioned_user_ids),
          }
        : null,
      // json_group_array yields [null] for comments without mentions.
      mentionedUserIds: parseIds(stat?.mentioned),
      completedAt: r.completed_at,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
    if (withDetails) {
      v.comments = await commentsFor(db, r.id);
      v.attachments = await attachmentsFor(db, r.id);
    }
    out.push(v);
  }
  return out;
}

export async function fetchView(db: D1Database, orgId: string, id: string) {
  const row = await db.prepare(`${TASK_SELECT} AND t.id = ?`).bind(orgId, id).first<TaskRow>();
  if (!row) throw taskNotFound();
  return (await present(db, [row], true))[0];
}
