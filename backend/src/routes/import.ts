//! Bulk import: other systems push tasks (with checklist, assignees, project and
//! labels) in one request. Re-sending the same `externalId` updates the task
//! instead of creating a duplicate, so a sync script can simply push everything
//! again. The whole request is validated first and written in one atomic D1
//! batch: either every task is saved or none is.

import { Hono } from "hono";
import { isLead } from "../auth";
import type { AppEnv } from "../env";
import {
  AppError,
  type Body,
  date,
  has,
  newId,
  nowIso,
  ok,
  oneOf,
  optionalText,
  readJson,
  requiredStr,
  requireText,
  searchable,
  str,
} from "../http";
import { insertNotifications, type NewNotification } from "../notify";
import { PRIORITIES, TASK_STATUSES } from "../tasks-common";

export const IMPORT_MAX_TASKS = 100;
const MAX_CHECKLIST = 50;
const MAX_ASSIGNEES = 20;
const MAX_LABELS = 20;
const DEFAULT_LABEL_COLOR = "#4f46e5";

type Status = (typeof TASK_STATUSES)[number];
type Priority = (typeof PRIORITIES)[number];

/** One task of the request. `undefined` means "not sent" (keep the current value on update). */
interface Item {
  index: number;
  externalId: string | null;
  title: string;
  description: string | null | undefined;
  status: Status | undefined;
  priority: Priority | undefined;
  dueAt: string | null | undefined;
  project: string | null | undefined;
  assignees: string[] | undefined;
  labels: string[] | undefined;
  checklist: { title: string; done: boolean | undefined }[] | undefined;
}

interface ItemError {
  index: number;
  externalId?: string | null;
  message: string;
}

function stringList(body: Body, field: string, max: number): string[] | undefined {
  const v = body[field];
  if (v === undefined || v === null) return undefined;
  if (!Array.isArray(v) || !v.every((x) => typeof x === "string")) {
    throw AppError.validation(`${field} phải là danh sách chuỗi`);
  }
  if (v.length > max) throw AppError.validation(`${field}: tối đa ${max} mục`);
  return v as string[];
}

function parseItem(raw: unknown, index: number): Item {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw AppError.validation("mỗi task phải là một đối tượng JSON");
  }
  const body = raw as Body;
  const rawExternal = str(body, "externalId");
  const externalId = rawExternal === undefined ? null : requireText(rawExternal, "externalId", 1, 200);

  const assignees = stringList(body, "assignees", MAX_ASSIGNEES)?.map((e) => e.trim().toLowerCase());
  const labels = stringList(body, "labels", MAX_LABELS)?.map((l) => requireText(l, "Tên nhãn", 1, 40));

  let checklist: Item["checklist"];
  if (body.checklist !== undefined && body.checklist !== null) {
    if (!Array.isArray(body.checklist)) throw AppError.validation("checklist phải là danh sách");
    if (body.checklist.length > MAX_CHECKLIST) throw AppError.validation(`checklist: tối đa ${MAX_CHECKLIST} mục`);
    const byTitle = new Map<string, { title: string; done: boolean | undefined }>();
    for (const entry of body.checklist) {
      if (typeof entry === "string") {
        const title = requireText(entry, "Mục checklist", 1, 300);
        byTitle.set(title, { title, done: undefined });
      } else if (typeof entry === "object" && entry !== null && !Array.isArray(entry)) {
        const e = entry as Body;
        const title = requireText(requiredStr(e, "title"), "Mục checklist", 1, 300);
        const done = e.done;
        if (done !== undefined && done !== null && typeof done !== "boolean") {
          throw AppError.validation("checklist[].done phải là true/false");
        }
        byTitle.set(title, { title, done: typeof done === "boolean" ? done : undefined });
      } else {
        throw AppError.validation('mỗi mục checklist là một chuỗi hoặc { "title", "done" }');
      }
    }
    checklist = [...byTitle.values()];
  }

  const rawProject = body.project;
  let project: string | null | undefined;
  if (rawProject === null) project = null;
  else if (rawProject !== undefined) {
    if (typeof rawProject !== "string") throw AppError.validation("project phải là tên dự án (chuỗi)");
    project = requireText(rawProject, "Tên dự án", 2, 200);
  }

  return {
    index,
    externalId,
    title: requireText(requiredStr(body, "title"), "Tiêu đề", 1, 300),
    description: has(body, "description") ? optionalText(str(body, "description"), "Mô tả", 10_000) : undefined,
    status: oneOf(str(body, "status"), TASK_STATUSES, "Trạng thái"),
    priority: oneOf(str(body, "priority"), PRIORITIES, "Độ ưu tiên"),
    dueAt: has(body, "dueAt") ? (date(body, "dueAt") ?? null) : undefined,
    project,
    assignees: assignees ? [...new Set(assignees)] : undefined,
    labels,
    checklist,
  };
}

/**
 * Splits rows into JSON parameters of bounded size (D1 caps the size of a single
 * value), one statement per chunk.
 */
function chunked(db: D1Database, sql: string, rows: unknown[], ...before: unknown[]): D1PreparedStatement[] {
  const statements: D1PreparedStatement[] = [];
  let chunk: string[] = [];
  let size = 0;
  const flush = () => {
    if (chunk.length) statements.push(db.prepare(sql).bind(...before, `[${chunk.join(",")}]`));
    chunk = [];
    size = 0;
  };
  for (const row of rows) {
    const json = JSON.stringify(row);
    if (size + json.length > 400_000) flush();
    chunk.push(json);
    size += json.length;
  }
  flush();
  return statements;
}

interface ExistingTask {
  id: string;
  number: number;
  external_id: string;
  title: string;
  description: string | null;
  status: Status;
  priority: Priority;
  due_at: string | null;
  project_id: string | null;
  completed_at: string | null;
}

const lower = (s: string) => s.toLocaleLowerCase("vi");

export const importRoutes = new Hono<AppEnv>().post("/import/tasks", async (c) => {
  const body = await readJson(c);
  if (!Array.isArray(body.tasks)) throw AppError.validation('Cần trường "tasks" là một danh sách');
  if (body.tasks.length === 0) throw AppError.validation('"tasks" đang rỗng');
  if (body.tasks.length > IMPORT_MAX_TASKS) {
    throw AppError.validation(`Mỗi lần import tối đa ${IMPORT_MAX_TASKS} task; hãy chia nhỏ`);
  }
  const createMissingProjects = body.createMissingProjects === true;
  const createMissingLabels = body.createMissingLabels !== false;

  const db = c.env.DB;
  const orgId = c.get("orgId");
  const actor = c.get("user");
  const errors: ItemError[] = [];

  // ── 1. Parse every item, collecting all problems at once ───────────────────
  const items: Item[] = [];
  const seenExternal = new Set<string>();
  body.tasks.forEach((raw: unknown, index: number) => {
    try {
      const item = parseItem(raw, index);
      if (item.externalId !== null) {
        if (seenExternal.has(item.externalId)) {
          throw AppError.validation(`externalId "${item.externalId}" xuất hiện nhiều lần trong cùng request`);
        }
        seenExternal.add(item.externalId);
      }
      items.push(item);
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
      const externalId = (raw as { externalId?: unknown })?.externalId;
      errors.push({ index, externalId: typeof externalId === "string" ? externalId : null, message: e.message });
    }
  });

  // ── 2. Resolve emails, project and label names, existing tasks ─────────────
  const emails = [...new Set(items.flatMap((i) => i.assignees ?? []))];
  const projectKeys = [...new Set(items.flatMap((i) => (i.project ? [searchable(i.project)] : [])))];
  const externalIds = [...seenExternal];
  const extIn = "(SELECT value FROM json_each(?2))";
  const existingTaskIds = `SELECT id FROM tasks WHERE organization_id = ?1 AND deleted_at IS NULL AND external_id IN ${extIn}`;
  const [membersRes, projectsRes, labelsRes, tasksRes, assigneesRes, taskLabelsRes, checklistRes] = await db.batch([
    db
      .prepare(
        `SELECT u.id, u.email FROM organization_members m JOIN users u ON u.id = m.user_id
         WHERE m.organization_id = ?1 AND m.status = 'ACTIVE' AND u.email IN (SELECT value FROM json_each(?2))`,
      )
      .bind(orgId, JSON.stringify(emails)),
    db
      .prepare(
        `SELECT id, name_search FROM projects
         WHERE organization_id = ?1 AND deleted_at IS NULL AND name_search IN (SELECT value FROM json_each(?2))`,
      )
      .bind(orgId, JSON.stringify(projectKeys)),
    db.prepare("SELECT id, name FROM labels WHERE organization_id = ?1").bind(orgId),
    db
      .prepare(
        `SELECT id, number, external_id, title, description, status, priority, due_at, project_id, completed_at
         FROM tasks WHERE organization_id = ?1 AND deleted_at IS NULL AND external_id IN ${extIn}`,
      )
      .bind(orgId, JSON.stringify(externalIds)),
    db
      .prepare(`SELECT task_id, user_id FROM task_assignees WHERE task_id IN (${existingTaskIds})`)
      .bind(orgId, JSON.stringify(externalIds)),
    db
      .prepare(`SELECT task_id, label_id FROM task_labels WHERE task_id IN (${existingTaskIds})`)
      .bind(orgId, JSON.stringify(externalIds)),
    db
      .prepare(`SELECT id, task_id, title, is_done, position FROM checklist_items WHERE task_id IN (${existingTaskIds})`)
      .bind(orgId, JSON.stringify(externalIds)),
  ]);

  const memberByEmail = new Map((membersRes.results as { id: string; email: string }[]).map((m) => [m.email, m.id]));
  const projectByKey = new Map(
    (projectsRes.results as { id: string; name_search: string }[]).map((p) => [p.name_search, p.id]),
  );
  const labelByKey = new Map((labelsRes.results as { id: string; name: string }[]).map((l) => [lower(l.name), l.id]));
  const existingByExternal = new Map((tasksRes.results as ExistingTask[]).map((t) => [t.external_id, t]));
  const groupBy = <T extends { task_id: string }>(rows: T[]) => {
    const map = new Map<string, T[]>();
    for (const r of rows) map.set(r.task_id, [...(map.get(r.task_id) ?? []), r]);
    return map;
  };
  const oldAssignees = groupBy(assigneesRes.results as { task_id: string; user_id: string }[]);
  const oldLabels = groupBy(taskLabelsRes.results as { task_id: string; label_id: string }[]);
  const oldChecklist = groupBy(
    checklistRes.results as { id: string; task_id: string; title: string; is_done: number; position: number }[],
  );

  const newProjects = new Map<string, { id: string; name: string }>();
  const newLabels = new Map<string, { id: string; name: string }>();
  const canCreateProjects = isLead(c.get("role"));

  const resolved = items.map((item) => {
    const fail = (message: string) => errors.push({ index: item.index, externalId: item.externalId, message });
    const assigneeIds = item.assignees?.map((email) => {
      const id = memberByEmail.get(email);
      if (!id) fail(`Không có thành viên đang hoạt động với email ${email}`);
      return id ?? "";
    });
    let projectId: string | null | undefined = item.project === null ? null : undefined;
    if (item.project) {
      const key = searchable(item.project);
      projectId = projectByKey.get(key) ?? newProjects.get(key)?.id;
      if (!projectId) {
        if (!createMissingProjects) {
          fail(`Không có dự án "${item.project}" (gửi createMissingProjects: true để tự tạo)`);
        } else if (!canCreateProjects) {
          fail(`Chỉ Admin hoặc Quản lý được tạo dự án mới ("${item.project}")`);
        } else {
          projectId = newId();
          newProjects.set(key, { id: projectId, name: item.project });
        }
      }
    }
    const labelIds = item.labels?.map((name) => {
      const key = lower(name);
      let id = labelByKey.get(key) ?? newLabels.get(key)?.id;
      if (!id) {
        if (!createMissingLabels) fail(`Không có nhãn "${name}"`);
        else {
          id = newId();
          newLabels.set(key, { id, name });
        }
      }
      return id ?? "";
    });
    return {
      item,
      existing: item.externalId ? existingByExternal.get(item.externalId) : undefined,
      assigneeIds: assigneeIds ? [...new Set(assigneeIds)] : undefined,
      projectId,
      labelIds: labelIds ? [...new Set(labelIds)] : undefined,
    };
  });
  if (errors.length) throw invalid(errors);

  // ── 3. Build the writes ────────────────────────────────────────────────────
  const now = nowIso();
  const newCount = resolved.filter((r) => !r.existing).length;
  let firstNumber = 0;
  if (newCount > 0) {
    const seq = await db
      .prepare("UPDATE organizations SET task_seq = task_seq + ? WHERE id = ? RETURNING task_seq")
      .bind(newCount, orgId)
      .first<{ task_seq: number }>();
    if (!seq) throw AppError.internal();
    firstNumber = seq.task_seq - newCount + 1;
  }

  const insertRows: Record<string, unknown>[] = [];
  const updateRows: Record<string, unknown>[] = [];
  const assigneeDeletes: { t: string; keep: string[] }[] = [];
  const assigneeInserts: { t: string; u: string }[] = [];
  const labelReplaces: string[] = [];
  const labelInserts: { t: string; l: string }[] = [];
  const checklistInserts: Record<string, unknown>[] = [];
  const checklistUpdates: { id: string; d: number }[] = [];
  const progressTasks: string[] = [];
  const notifications: NewNotification[] = [];
  const results: { index: number; externalId: string | null; id: string; number: number; action: string }[] = [];
  let nextNumber = firstNumber;
  const startMs = Date.parse(now);

  for (const { item, existing, assigneeIds, projectId, labelIds } of resolved) {
    let changed = false;
    let taskId: string;
    let num: number;
    let title: string;

    if (existing) {
      taskId = existing.id;
      num = existing.number;
      title = item.title;
      const status = item.status ?? existing.status;
      const final = {
        id: taskId,
        title,
        description: item.description === undefined ? existing.description : item.description,
        status,
        priority: item.priority ?? existing.priority,
        due_at: item.dueAt === undefined ? existing.due_at : item.dueAt,
        project_id: projectId === undefined ? existing.project_id : projectId,
        completed_at: status !== "DONE" ? null : existing.status === "DONE" ? existing.completed_at : now,
      };
      const same =
        final.title === existing.title &&
        final.description === existing.description &&
        final.status === existing.status &&
        final.priority === existing.priority &&
        final.due_at === existing.due_at &&
        final.project_id === existing.project_id;
      if (!same) {
        changed = true;
        updateRows.push({ ...final, search_text: searchable(final.title, final.description) });
      }
    } else {
      taskId = newId();
      num = nextNumber++;
      title = item.title;
      changed = true;
      const status = item.status ?? "NEW";
      const description = item.description ?? null;
      insertRows.push({
        id: taskId,
        number: num,
        external_id: item.externalId,
        project_id: projectId ?? null,
        title,
        description,
        search_text: searchable(title, description),
        status,
        priority: item.priority ?? "P3",
        progress: status === "DONE" ? 100 : 0,
        due_at: item.dueAt ?? null,
        completed_at: status === "DONE" ? now : null,
        // Keeps the request order visible in "newest first" lists.
        created_at: new Date(startMs + item.index).toISOString(),
      });
    }

    if (assigneeIds) {
      const before = new Set((existing && oldAssignees.get(existing.id)?.map((a) => a.user_id)) || []);
      const added = assigneeIds.filter((u) => !before.has(u));
      const removed = [...before].filter((u) => !assigneeIds.includes(u));
      if (existing && removed.length) assigneeDeletes.push({ t: taskId, keep: assigneeIds });
      for (const u of added) {
        assigneeInserts.push({ t: taskId, u });
        if (u !== actor.id) {
          notifications.push({
            orgId,
            userId: u,
            type: "task.assigned",
            title: `Bạn được giao: ${title}`,
            body: `${actor.name} đã giao task #${num} cho bạn`,
            payload: { taskId },
            dedupeKey: `task.assigned:${taskId}:${u}:${newId()}`,
          });
        }
      }
      if (added.length || removed.length) changed = true;
    }

    if (labelIds) {
      const before = new Set((existing && oldLabels.get(existing.id)?.map((l) => l.label_id)) || []);
      const differs = before.size !== labelIds.length || labelIds.some((l) => !before.has(l));
      if (differs) {
        changed = true;
        if (existing) labelReplaces.push(taskId);
        for (const l of labelIds) labelInserts.push({ t: taskId, l });
      }
    }

    if (item.checklist) {
      const current = (existing && oldChecklist.get(existing.id)) || [];
      const byTitle = new Map(current.map((ci) => [ci.title, ci]));
      let position = current.reduce((max, ci) => Math.max(max, ci.position), -1) + 1;
      let touched = false;
      for (const entry of item.checklist) {
        const found = byTitle.get(entry.title);
        if (found) {
          if (entry.done !== undefined && (found.is_done === 1) !== entry.done) {
            checklistUpdates.push({ id: found.id, d: entry.done ? 1 : 0 });
            touched = true;
          }
        } else {
          checklistInserts.push({ id: newId(), t: taskId, title: entry.title, d: entry.done ? 1 : 0, p: position++ });
          touched = true;
        }
      }
      if (touched) {
        changed = true;
        progressTasks.push(taskId);
      }
    }

    results.push({
      index: item.index,
      externalId: item.externalId,
      id: taskId,
      number: num,
      action: existing ? (changed ? "updated" : "unchanged") : "created",
    });
  }

  // ── 4. One atomic batch ────────────────────────────────────────────────────
  const statements: (D1PreparedStatement | null)[] = [
    ...chunked(
      db,
      `INSERT INTO projects (id, organization_id, name, name_search, owner_id, created_at, updated_at)
       SELECT value ->> '$.id', ?1, value ->> '$.name', value ->> '$.key', ?2, ?3, ?3 FROM json_each(?4)`,
      [...newProjects].map(([key, p]) => ({ ...p, key })),
      orgId,
      actor.id,
      now,
    ),
    ...chunked(
      db,
      `INSERT INTO labels (id, organization_id, name, color)
       SELECT value ->> '$.id', ?1, value ->> '$.name', ?2 FROM json_each(?3)`,
      [...newLabels.values()],
      orgId,
      DEFAULT_LABEL_COLOR,
    ),
    ...chunked(
      db,
      `INSERT INTO tasks (id, organization_id, number, external_id, project_id, title, description, search_text, status,
                          priority, progress, due_at, creator_id, completed_at, created_at, updated_at)
       SELECT value ->> '$.id', ?1, value ->> '$.number', value ->> '$.external_id', value ->> '$.project_id',
              value ->> '$.title', value ->> '$.description', value ->> '$.search_text', value ->> '$.status',
              value ->> '$.priority', value ->> '$.progress', value ->> '$.due_at', ?2, value ->> '$.completed_at',
              value ->> '$.created_at', value ->> '$.created_at'
       FROM json_each(?3)`,
      insertRows,
      orgId,
      actor.id,
    ),
    ...chunked(
      db,
      `UPDATE tasks SET
         title = u.title, description = u.description, search_text = u.search_text, status = u.status,
         priority = u.priority, due_at = u.due_at, project_id = u.project_id, completed_at = u.completed_at,
         progress = CASE WHEN u.status = 'DONE' THEN 100 ELSE tasks.progress END,
         version = tasks.version + 1, updated_at = ?2
       FROM (SELECT value ->> '$.id' AS id, value ->> '$.title' AS title, value ->> '$.description' AS description,
                    value ->> '$.search_text' AS search_text, value ->> '$.status' AS status,
                    value ->> '$.priority' AS priority, value ->> '$.due_at' AS due_at,
                    value ->> '$.project_id' AS project_id, value ->> '$.completed_at' AS completed_at
             FROM json_each(?3)) AS u
       WHERE tasks.id = u.id AND tasks.organization_id = ?1`,
      updateRows,
      orgId,
      now,
    ),
    ...chunked(
      db,
      `DELETE FROM task_assignees WHERE EXISTS (
         SELECT 1 FROM json_each(?1) d
         WHERE d.value ->> '$.t' = task_assignees.task_id
           AND task_assignees.user_id NOT IN (SELECT k.value FROM json_each(d.value -> '$.keep') k))`,
      assigneeDeletes,
    ),
    ...chunked(
      db,
      `INSERT OR IGNORE INTO task_assignees (task_id, user_id, assigned_at)
       SELECT value ->> '$.t', value ->> '$.u', ?1 FROM json_each(?2)`,
      assigneeInserts,
      now,
    ),
    ...chunked(db, "DELETE FROM task_labels WHERE task_id IN (SELECT value FROM json_each(?1))", labelReplaces),
    ...chunked(
      db,
      `INSERT OR IGNORE INTO task_labels (task_id, label_id) SELECT value ->> '$.t', value ->> '$.l' FROM json_each(?1)`,
      labelInserts,
    ),
    ...chunked(
      db,
      `INSERT INTO checklist_items (id, task_id, title, is_done, position, created_at)
       SELECT value ->> '$.id', value ->> '$.t', value ->> '$.title', value ->> '$.d', value ->> '$.p', ?1 FROM json_each(?2)`,
      checklistInserts,
      now,
    ),
    ...chunked(
      db,
      `UPDATE checklist_items SET is_done = u.d
       FROM (SELECT value ->> '$.id' AS id, value ->> '$.d' AS d FROM json_each(?1)) AS u
       WHERE checklist_items.id = u.id`,
      checklistUpdates,
    ),
    ...chunked(
      db,
      `UPDATE tasks SET
         progress = (SELECT CAST(round(100.0 * sum(is_done) / count(*)) AS INTEGER) FROM checklist_items WHERE task_id = tasks.id),
         updated_at = ?1
       WHERE id IN (SELECT value FROM json_each(?2)) AND status <> 'DONE'
         AND EXISTS (SELECT 1 FROM checklist_items WHERE task_id = tasks.id)`,
      progressTasks,
      now,
    ),
    insertNotifications(db, notifications),
  ];
  const batch = statements.filter((s): s is D1PreparedStatement => s !== null);
  if (batch.length) await db.batch(batch);

  const count = (action: string) => results.filter((r) => r.action === action).length;
  return ok(c, {
    created: count("created"),
    updated: count("updated"),
    unchanged: count("unchanged"),
    createdProjects: [...newProjects.values()].map((p) => p.name),
    createdLabels: [...newLabels.values()].map((l) => l.name),
    items: results,
  });
});

function invalid(errors: ItemError[]) {
  return new AppError(
    400,
    "IMPORT_INVALID",
    `Có ${errors.length} lỗi trong dữ liệu import, chưa có task nào được lưu`,
    [...errors].sort((a, b) => a.index - b.index),
  );
}
