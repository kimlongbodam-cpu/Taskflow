import { Hono } from "hono";
import { isLead } from "../auth";
import type { AppEnv } from "../env";
import {
  AppError,
  date,
  has,
  int,
  newId,
  nowIso,
  ok,
  oneOf,
  optionalText,
  pathId,
  queryBool,
  queryInt,
  queryUuid,
  readJson,
  requiredStr,
  requireText,
  searchable,
  searchPattern,
  str,
  uuid,
  uuidList,
} from "../http";
import { insertNotifications, type NewNotification } from "../notify";
import { fetchView, findTask, present, PRIORITIES, TASK_SELECT, TASK_STATUSES, type TaskRow } from "../tasks-common";

const MAX_ASSIGNEES = 20;

async function validateAssignees(db: D1Database, orgId: string, ids: string[]): Promise<string[]> {
  if (ids.length > MAX_ASSIGNEES) throw AppError.validation(`Tối đa ${MAX_ASSIGNEES} người phụ trách`);
  if (ids.length === 0) return ids;
  const row = await db
    .prepare(
      `SELECT count(*) AS n FROM organization_members
       WHERE organization_id = ? AND status = 'ACTIVE' AND user_id IN (SELECT value FROM json_each(?))`,
    )
    .bind(orgId, JSON.stringify(ids))
    .first<{ n: number }>();
  if ((row?.n ?? 0) !== ids.length) {
    throw AppError.badRequest("INVALID_ASSIGNEE", "Người được giao phải là thành viên đang hoạt động của team");
  }
  return ids;
}

async function validateProject(db: D1Database, orgId: string, projectId: string) {
  const row = await db
    .prepare("SELECT 1 AS ok FROM projects WHERE id = ? AND organization_id = ? AND deleted_at IS NULL")
    .bind(projectId, orgId)
    .first();
  if (!row) throw AppError.badRequest("INVALID_PROJECT", "Dự án không tồn tại trong team hiện tại");
}

function assignedNotification(
  orgId: string,
  actorName: string,
  taskId: string,
  num: number,
  title: string,
  userId: string,
): NewNotification {
  return {
    orgId,
    userId,
    type: "task.assigned",
    title: `Bạn được giao: ${title}`,
    body: `${actorName} đã giao task #${num} cho bạn`,
    payload: { taskId },
    dedupeKey: `task.assigned:${taskId}:${userId}:${newId()}`,
  };
}

const compact = <T>(items: (T | null)[]) => items.filter((x): x is T => x !== null);

export const taskRoutes = new Hono<AppEnv>()
  .get("/tasks", async (c) => {
    const status = oneOf(c.req.query("status") || undefined, TASK_STATUSES, "Trạng thái") ?? null;
    const projectId = queryUuid(c, "projectId") ?? null;
    const assignee = queryBool(c, "mine") ? c.get("user").id : (queryUuid(c, "assigneeId") ?? null);
    const search = searchPattern(c.req.query("search")) ?? null;
    const limit = queryInt(c, "limit", 200, 1, 500);
    const externalId = c.req.query("externalId") || null;
    const { results } = await c.env.DB.prepare(
      `${TASK_SELECT}
         AND (?2 IS NULL OR t.status = ?2)
         AND (?3 IS NULL OR t.project_id = ?3)
         AND (?4 IS NULL OR EXISTS (SELECT 1 FROM task_assignees a WHERE a.task_id = t.id AND a.user_id = ?4))
         AND (?5 IS NULL OR t.search_text LIKE ?5 ESCAPE '\\')
         AND (?7 IS NULL OR t.external_id = ?7)
       ORDER BY t.created_at DESC, t.id DESC LIMIT ?6`,
    )
      .bind(c.get("orgId"), status, projectId, assignee, search, limit, externalId)
      .all<TaskRow>();
    return ok(c, { items: await present(c.env.DB, results, false) });
  })

  .get("/tasks/:id", async (c) => ok(c, await fetchView(c.env.DB, c.get("orgId"), pathId(c, "id"))))

  .post("/tasks", async (c) => {
    const body = await readJson(c);
    const title = requireText(requiredStr(body, "title"), "Tiêu đề", 1, 300);
    const description = optionalText(str(body, "description"), "Mô tả", 10_000);
    const priority = oneOf(str(body, "priority"), PRIORITIES, "Độ ưu tiên") ?? "P3";
    const status = oneOf(str(body, "status"), TASK_STATUSES, "Trạng thái") ?? "NEW";
    const dueAt = date(body, "dueAt") ?? null;
    const projectId = uuid(body, "projectId") ?? null;
    const db = c.env.DB;
    const orgId = c.get("orgId");
    const user = c.get("user");
    const assignees = await validateAssignees(db, orgId, uuidList(body, "assigneeIds") ?? []);
    if (projectId) await validateProject(db, orgId, projectId);

    const seq = await db
      .prepare("UPDATE organizations SET task_seq = task_seq + 1 WHERE id = ? RETURNING task_seq")
      .bind(orgId)
      .first<{ task_seq: number }>();
    if (!seq) throw AppError.internal();
    const num = seq.task_seq;
    const id = newId();
    const now = nowIso();
    const done = status === "DONE";
    await db.batch(
      compact([
        db
          .prepare(
            `INSERT INTO tasks (id, organization_id, number, project_id, title, description, search_text, status,
                                priority, progress, due_at, creator_id, completed_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            id,
            orgId,
            num,
            projectId,
            title,
            description,
            searchable(title, description),
            status,
            priority,
            done ? 100 : 0,
            dueAt,
            user.id,
            done ? now : null,
            now,
            now,
          ),
        assignees.length
          ? db
              .prepare("INSERT INTO task_assignees (task_id, user_id) SELECT ?, value FROM json_each(?)")
              .bind(id, JSON.stringify(assignees))
          : null,
        insertNotifications(
          db,
          assignees.filter((u) => u !== user.id).map((u) => assignedNotification(orgId, user.name, id, num, title, u)),
        ),
      ]),
    );
    return ok(c, await fetchView(db, orgId, id));
  })

  .patch("/tasks/:id", async (c) => {
    const id = pathId(c, "id");
    const db = c.env.DB;
    const orgId = c.get("orgId");
    const user = c.get("user");
    const task = await findTask(db, orgId, id);
    const body = await readJson(c);
    const version = int(body, "version");
    if (version === undefined) throw AppError.validation("Dữ liệu gửi lên không hợp lệ: thiếu version");
    const rawTitle = str(body, "title");
    const title = rawTitle === undefined ? null : requireText(rawTitle, "Tiêu đề", 1, 300);
    const setDescription = has(body, "description");
    const description = setDescription ? optionalText(str(body, "description"), "Mô tả", 10_000) : null;
    const status = oneOf(str(body, "status"), TASK_STATUSES, "Trạng thái") ?? null;
    const priority = oneOf(str(body, "priority"), PRIORITIES, "Độ ưu tiên") ?? null;
    const progress = int(body, "progress") ?? null;
    if (progress !== null && (progress < 0 || progress > 100)) throw AppError.validation("Tiến độ phải từ 0 đến 100");
    const setDue = has(body, "dueAt");
    const dueAt = setDue ? (date(body, "dueAt") ?? null) : null;
    const setProject = has(body, "projectId");
    const projectId = setProject ? (uuid(body, "projectId") ?? null) : null;
    if (projectId) await validateProject(db, orgId, projectId);
    const rawAssignees = uuidList(body, "assigneeIds");
    const assignees = rawAssignees ? await validateAssignees(db, orgId, rawAssignees) : null;

    const conflict = () =>
      AppError.conflict("TASK_VERSION_CONFLICT", "Task vừa được người khác cập nhật, hãy tải lại rồi thử lại");
    if (task.version !== version) throw conflict();

    const newTitle = title ?? task.title;
    const newDescription = setDescription ? description : task.description;
    const now = nowIso();
    // The version check makes this the only writer of this version, so the status
    // read above (for that same version) is the previous status.
    const updated = await db
      .prepare(
        `UPDATE tasks SET
           title = ?4,
           description = ?5,
           search_text = ?6,
           status = COALESCE(?7, status),
           priority = COALESCE(?8, priority),
           progress = CASE WHEN COALESCE(?7, status) = 'DONE' THEN 100 ELSE COALESCE(?9, progress) END,
           due_at = CASE WHEN ?10 THEN ?11 ELSE due_at END,
           project_id = CASE WHEN ?12 THEN ?13 ELSE project_id END,
           completed_at = CASE
             WHEN COALESCE(?7, status) <> 'DONE' THEN NULL
             WHEN status = 'DONE' THEN completed_at
             ELSE ?14 END,
           version = version + 1,
           updated_at = ?14
         WHERE id = ?1 AND organization_id = ?2 AND deleted_at IS NULL AND version = ?3
         RETURNING id`,
      )
      .bind(
        id,
        orgId,
        version,
        newTitle,
        newDescription,
        searchable(newTitle, newDescription),
        status,
        priority,
        progress,
        setDue ? 1 : 0,
        dueAt,
        setProject ? 1 : 0,
        projectId,
        now,
      )
      .first();
    if (!updated) throw conflict();
    const previousStatus = task.status;

    const statements: (D1PreparedStatement | null)[] = [];
    const notifications: NewNotification[] = [];
    if (assignees) {
      const { results } = await db
        .prepare("SELECT user_id FROM task_assignees WHERE task_id = ?")
        .bind(id)
        .all<{ user_id: string }>();
      const old = new Set(results.map((r) => r.user_id));
      const added = assignees.filter((u) => !old.has(u));
      statements.push(
        db
          .prepare("DELETE FROM task_assignees WHERE task_id = ? AND user_id NOT IN (SELECT value FROM json_each(?))")
          .bind(id, JSON.stringify(assignees)),
      );
      if (added.length) {
        statements.push(
          db
            .prepare("INSERT INTO task_assignees (task_id, user_id) SELECT ?, value FROM json_each(?)")
            .bind(id, JSON.stringify(added)),
        );
      }
      for (const u of added) {
        if (u !== user.id) notifications.push(assignedNotification(orgId, user.name, id, task.number, newTitle, u));
      }
    }

    if (status && status !== previousStatus && task.creator_id !== user.id) {
      const message =
        status === "REVIEW"
          ? { type: "task.review", heading: `Cần duyệt: ${newTitle}`, verb: "chuyển sang chờ duyệt" }
          : status === "DONE"
            ? { type: "task.done", heading: `Đã xong: ${newTitle}`, verb: "đánh dấu hoàn thành" }
            : null;
      if (message) {
        notifications.push({
          orgId,
          userId: task.creator_id,
          type: message.type,
          title: message.heading,
          body: `${user.name} đã ${message.verb} task #${task.number}`,
          payload: { taskId: id },
          dedupeKey: `${message.type}:${id}:${newId()}`,
        });
      }
    }
    statements.push(insertNotifications(db, notifications));
    const batch = compact(statements);
    if (batch.length) await db.batch(batch);
    return ok(c, await fetchView(db, orgId, id));
  })

  .delete("/tasks/:id", async (c) => {
    const id = pathId(c, "id");
    const db = c.env.DB;
    const orgId = c.get("orgId");
    const task = await findTask(db, orgId, id);
    if (task.creator_id !== c.get("user").id && !isLead(c.get("role"))) {
      throw AppError.forbidden("ROLE_REQUIRED", "Chỉ người tạo task hoặc Admin/Quản lý được xóa task");
    }
    await db
      .prepare("UPDATE tasks SET deleted_at = ?, version = version + 1 WHERE id = ? AND organization_id = ?")
      .bind(nowIso(), id, orgId)
      .run();
    return ok(c, { id, deleted: true });
  });
