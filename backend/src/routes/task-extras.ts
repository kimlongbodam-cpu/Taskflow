//! Checklist, labels, comments and attachments of a task.

import { Hono } from "hono";
import type { AppEnv } from "../env";
import { AppError, bool, isUuid, newId, nowIso, ok, pathId, readJson, requiredStr, requireText, str } from "../http";
import { insertNotifications, type NewNotification } from "../notify";
import { attachmentsFor, commentsFor, downloadUrl, findTask } from "../tasks-common";

export const MAX_FILE_BYTES = 8 * 1024 * 1024;

const itemNotFound = () => AppError.notFound("CHECKLIST_ITEM_NOT_FOUND", "Mục checklist không tồn tại");

/** Keeps task progress in line with its checklist (a finished task stays at 100%). */
const syncProgress = (db: D1Database, taskId: string) =>
  db
    .prepare(
      `UPDATE tasks SET
         progress = (SELECT CAST(round(100.0 * sum(is_done) / count(*)) AS INTEGER) FROM checklist_items WHERE task_id = ?1),
         updated_at = ?2
       WHERE id = ?1 AND status <> 'DONE' AND EXISTS (SELECT 1 FROM checklist_items WHERE task_id = ?1)`,
    )
    .bind(taskId, nowIso());

interface ItemRow {
  id: string;
  title: string;
  is_done: number;
  position: number;
}
const itemJson = (r: ItemRow) => ({ id: r.id, title: r.title, isDone: r.is_done === 1, position: r.position });

/** Finds `@Tên Thành Viên` (case-insensitive, longest name wins) and `@<uuid>` mentions. */
export function parseMentions(body: string, members: { id: string; name: string }[]): string[] {
  const sorted = [...members].sort((a, b) => [...b.name].length - [...a.name].length);
  const found: string[] = [];
  // Matched mentions are blanked out so "@Lan Anh" is not also read as "@Lan".
  let remaining = body;
  for (const m of sorted) {
    const name = m.name.trim();
    if (!name) continue;
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`@${escaped}(?=$|[^\\p{L}\\p{N}_])`, "giu");
    let matched = false;
    remaining = remaining.replace(re, (whole) => {
      matched = true;
      return " ".repeat(whole.length);
    });
    if (matched && !found.includes(m.id)) found.push(m.id);
  }
  const uuidRe = /@([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi;
  for (const match of body.matchAll(uuidRe)) {
    const id = match[1].toLowerCase();
    if (members.some((m) => m.id === id) && !found.includes(id)) found.push(id);
  }
  return found;
}

/** Keeps letters (any script), digits and a few punctuation marks; everything else becomes `_`. */
export function sanitizeFileName(raw: string): string {
  const base = raw.split(/[/\\]/).pop() ?? raw;
  const cleaned = [...base]
    .map((ch) => (/[\p{L}\p{N}]/u.test(ch) || ".-_ ()".includes(ch) ? ch : "_"))
    .slice(0, 180)
    .join("");
  const trimmed = cleaned.trim().replace(/^\.+/, "");
  return trimmed || "file";
}

/** Types the browser may render as-is; anything else is served as an opaque download. */
const SAFE_INLINE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf", "text/plain"]);

function contentDisposition(fileName: string): string {
  const ascii = [...fileName].map((ch) => (/[A-Za-z0-9.\-_ ()]/.test(ch) ? ch : "_")).join("");
  const encoded = [...new TextEncoder().encode(fileName)]
    .map((b) => {
      const ch = String.fromCharCode(b);
      return /[A-Za-z0-9.\-_]/.test(ch) ? ch : `%${b.toString(16).toUpperCase().padStart(2, "0")}`;
    })
    .join("");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

const labelJson = (r: { id: string; name: string; color: string }) => ({ id: r.id, name: r.name, color: r.color });

export const taskExtraRoutes = new Hono<AppEnv>()
  // ─── Checklist ────────────────────────────────────────────────────────────
  .post("/tasks/:id/checklist", async (c) => {
    const taskId = pathId(c, "id");
    const db = c.env.DB;
    await findTask(db, c.get("orgId"), taskId);
    const title = requireText(requiredStr(await readJson(c), "title"), "Nội dung", 1, 300);
    const [inserted] = await db.batch([
      db
        .prepare(
          `INSERT INTO checklist_items (id, task_id, title, position)
           VALUES (?1, ?2, ?3, (SELECT COALESCE(max(position) + 1, 0) FROM checklist_items WHERE task_id = ?2))
           RETURNING id, title, is_done, position`,
        )
        .bind(newId(), taskId, title),
      syncProgress(db, taskId),
    ]);
    return ok(c, itemJson((inserted.results as ItemRow[])[0]));
  })

  .patch("/tasks/:id/checklist/:itemId", async (c) => {
    const taskId = pathId(c, "id");
    const itemId = pathId(c, "itemId");
    const db = c.env.DB;
    await findTask(db, c.get("orgId"), taskId);
    const body = await readJson(c);
    const rawTitle = str(body, "title");
    const title = rawTitle === undefined ? null : requireText(rawTitle, "Nội dung", 1, 300);
    const isDone = bool(body, "isDone");
    const [updated] = await db.batch([
      db
        .prepare(
          `UPDATE checklist_items SET title = COALESCE(?3, title), is_done = COALESCE(?4, is_done)
           WHERE id = ?1 AND task_id = ?2 RETURNING id, title, is_done, position`,
        )
        .bind(itemId, taskId, title, isDone === undefined ? null : isDone ? 1 : 0),
      syncProgress(db, taskId),
    ]);
    const row = (updated.results as ItemRow[])[0];
    if (!row) throw itemNotFound();
    return ok(c, itemJson(row));
  })

  .delete("/tasks/:id/checklist/:itemId", async (c) => {
    const taskId = pathId(c, "id");
    const itemId = pathId(c, "itemId");
    const db = c.env.DB;
    await findTask(db, c.get("orgId"), taskId);
    const [deleted] = await db.batch([
      db.prepare("DELETE FROM checklist_items WHERE id = ? AND task_id = ?").bind(itemId, taskId),
      syncProgress(db, taskId),
    ]);
    if (!deleted.meta.changes) throw itemNotFound();
    return ok(c, { id: itemId, deleted: true });
  })

  // ─── Labels ───────────────────────────────────────────────────────────────
  .get("/tasks/meta/labels", async (c) => {
    const { results } = await c.env.DB.prepare("SELECT id, name, color FROM labels WHERE organization_id = ? ORDER BY name")
      .bind(c.get("orgId"))
      .all<{ id: string; name: string; color: string }>();
    return ok(c, results.map(labelJson));
  })

  .post("/tasks/meta/labels", async (c) => {
    const body = await readJson(c);
    const name = requireText(requiredStr(body, "name"), "Tên nhãn", 1, 40);
    const color = str(body, "color") ?? "#4f46e5";
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) throw AppError.validation("Màu phải có dạng #RRGGBB");
    const id = newId();
    const result = await c.env.DB.prepare(
      "INSERT INTO labels (id, organization_id, name, color) VALUES (?, ?, ?, ?) ON CONFLICT (organization_id, name) DO NOTHING",
    )
      .bind(id, c.get("orgId"), name, color)
      .run();
    if (!result.meta.changes) throw AppError.badRequest("LABEL_EXISTS", "Nhãn này đã tồn tại");
    return ok(c, { id, name, color });
  })

  .post("/tasks/:id/labels", async (c) => {
    const taskId = pathId(c, "id");
    const db = c.env.DB;
    const orgId = c.get("orgId");
    await findTask(db, orgId, taskId);
    const body = await readJson(c);
    const raw = body.labelIds;
    if (!Array.isArray(raw) || !raw.every(isUuid)) {
      throw AppError.validation("Dữ liệu gửi lên không hợp lệ: labelIds phải là danh sách UUID");
    }
    const ids = [...new Set(raw.map((x) => x.toLowerCase()))];
    if (ids.length > 20) throw AppError.validation("Tối đa 20 nhãn cho một task");
    const json = JSON.stringify(ids);
    const found = await db
      .prepare("SELECT count(*) AS n FROM labels WHERE organization_id = ? AND id IN (SELECT value FROM json_each(?))")
      .bind(orgId, json)
      .first<{ n: number }>();
    if ((found?.n ?? 0) !== ids.length) {
      throw AppError.badRequest("INVALID_LABEL", "Một hoặc nhiều nhãn không hợp lệ");
    }
    const [, , current] = await db.batch([
      db.prepare("DELETE FROM task_labels WHERE task_id = ?").bind(taskId),
      db.prepare("INSERT INTO task_labels (task_id, label_id) SELECT ?, value FROM json_each(?)").bind(taskId, json),
      db
        .prepare(
          `SELECT l.id, l.name, l.color FROM task_labels tl JOIN labels l ON l.id = tl.label_id
           WHERE tl.task_id = ? ORDER BY l.name`,
        )
        .bind(taskId),
    ]);
    return ok(c, (current.results as { id: string; name: string; color: string }[]).map(labelJson));
  })

  // ─── Comments ─────────────────────────────────────────────────────────────
  .get("/tasks/:id/comments", async (c) => {
    const taskId = pathId(c, "id");
    await findTask(c.env.DB, c.get("orgId"), taskId);
    return ok(c, await commentsFor(c.env.DB, taskId));
  })

  .post("/tasks/:id/comments", async (c) => {
    const taskId = pathId(c, "id");
    const db = c.env.DB;
    const orgId = c.get("orgId");
    const user = c.get("user");
    const task = await findTask(db, orgId, taskId);
    const text = requireText(requiredStr(await readJson(c), "body"), "Bình luận", 1, 4000);
    const [membersRes, assigneesRes] = await db.batch([
      db
        .prepare(
          `SELECT u.id, u.name FROM organization_members m JOIN users u ON u.id = m.user_id
           WHERE m.organization_id = ? AND m.status = 'ACTIVE'`,
        )
        .bind(orgId),
      db.prepare("SELECT user_id FROM task_assignees WHERE task_id = ?").bind(taskId),
    ]);
    const mentioned = parseMentions(text, membersRes.results as { id: string; name: string }[]);

    const id = newId();
    const createdAt = nowIso();
    const preview = [...text].slice(0, 140).join("");
    const notified = new Set([user.id]);
    const notifications: NewNotification[] = [];
    for (const userId of mentioned) {
      if (notified.has(userId)) continue;
      notified.add(userId);
      notifications.push({
        orgId,
        userId,
        type: "task.mentioned",
        title: `${user.name} nhắc đến bạn trong #${task.number}`,
        body: preview,
        payload: { taskId, commentId: id },
        dedupeKey: `task.mentioned:${id}:${userId}`,
      });
    }
    const followers = [...(assigneesRes.results as { user_id: string }[]).map((r) => r.user_id), task.creator_id];
    for (const userId of followers) {
      if (notified.has(userId)) continue;
      notified.add(userId);
      notifications.push({
        orgId,
        userId,
        type: "task.commented",
        title: `Bình luận mới ở #${task.number}: ${task.title}`,
        body: `${user.name}: ${preview}`,
        payload: { taskId, commentId: id },
        dedupeKey: `task.commented:${id}:${userId}`,
      });
    }
    const insertComment = db
      .prepare(
        "INSERT INTO task_comments (id, task_id, author_id, body, mentioned_user_ids, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .bind(id, taskId, user.id, text, JSON.stringify(mentioned), createdAt);
    const notify = insertNotifications(db, notifications);
    await db.batch(notify ? [insertComment, notify] : [insertComment]);

    return ok(c, {
      id,
      body: text,
      mentionedUserIds: mentioned,
      createdAt,
      author: { id: user.id, name: user.name, email: user.email, avatar: null },
    });
  })

  // ─── Attachments (stored in R2) ───────────────────────────────────────────
  .get("/tasks/:id/attachments", async (c) => {
    const taskId = pathId(c, "id");
    await findTask(c.env.DB, c.get("orgId"), taskId);
    return ok(c, await attachmentsFor(c.env.DB, taskId));
  })

  .post("/tasks/:id/attachments", async (c) => {
    const taskId = pathId(c, "id");
    const db = c.env.DB;
    const orgId = c.get("orgId");
    const user = c.get("user");
    await findTask(db, orgId, taskId);
    const files = c.env.FILES;
    if (!files) {
      throw AppError.badRequest("ATTACHMENTS_DISABLED", "Tính năng đính kèm file chưa được bật (chưa cấu hình R2)");
    }
    const tooLarge = () => AppError.badRequest("FILE_TOO_LARGE", "File tối đa 8MB");
    const declared = Number(c.req.header("content-length") ?? "0");
    if (declared > MAX_FILE_BYTES + 64 * 1024) throw tooLarge();

    let form: FormData;
    try {
      form = await c.req.formData();
    } catch {
      throw AppError.badRequest("FILE_REQUIRED", "Chưa chọn file");
    }
    const file = form.get("file");
    if (!file || typeof file === "string") throw AppError.badRequest("FILE_REQUIRED", "Chưa chọn file");
    if (file.size === 0) throw AppError.badRequest("FILE_REQUIRED", "File rỗng");
    if (file.size > MAX_FILE_BYTES) throw tooLarge();

    const fileName = sanitizeFileName(file.name || "file");
    const mimeType = [...(file.type || "application/octet-stream")].slice(0, 120).join("");
    const id = newId();
    // The object key is only ids, so the user-provided name never becomes a path.
    const key = `${orgId}/${taskId}/${id}`;
    await files.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: mimeType } });
    const createdAt = nowIso();
    try {
      await db
        .prepare(
          `INSERT INTO task_attachments (id, task_id, uploader_id, file_name, mime_type, size_bytes, storage_key, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(id, taskId, user.id, fileName, mimeType, file.size, key, createdAt)
        .run();
    } catch (e) {
      await files.delete(key);
      throw e;
    }
    return ok(c, {
      id,
      fileName,
      mimeType,
      sizeBytes: file.size,
      createdAt,
      uploader: { id: user.id, name: user.name },
      downloadUrl: downloadUrl(id),
    });
  })

  .delete("/tasks/:id/attachments/:attachmentId", async (c) => {
    const taskId = pathId(c, "id");
    const attachmentId = pathId(c, "attachmentId");
    const db = c.env.DB;
    await findTask(db, c.get("orgId"), taskId);
    const row = await db
      .prepare("DELETE FROM task_attachments WHERE id = ? AND task_id = ? RETURNING storage_key")
      .bind(attachmentId, taskId)
      .first<{ storage_key: string }>();
    if (!row) throw AppError.notFound("ATTACHMENT_NOT_FOUND", "File không tồn tại");
    await c.env.FILES?.delete(row.storage_key);
    return ok(c, { id: attachmentId, deleted: true });
  })

  .get("/tasks/attachments/:attachmentId/download", async (c) => {
    const attachmentId = pathId(c, "attachmentId");
    const notFound = () => AppError.notFound("ATTACHMENT_NOT_FOUND", "File không tồn tại");
    const row = await c.env.DB.prepare(
      `SELECT a.file_name, a.mime_type, a.storage_key FROM task_attachments a
       JOIN tasks t ON t.id = a.task_id
       WHERE a.id = ? AND t.organization_id = ? AND t.deleted_at IS NULL`,
    )
      .bind(attachmentId, c.get("orgId"))
      .first<{ file_name: string; mime_type: string; storage_key: string }>();
    if (!row) throw notFound();
    const object = await c.env.FILES?.get(row.storage_key);
    if (!object) throw notFound();
    return new Response(object.body, {
      headers: {
        "content-type": SAFE_INLINE_TYPES.has(row.mime_type) ? row.mime_type : "application/octet-stream",
        "content-disposition": contentDisposition(row.file_name),
        "x-content-type-options": "nosniff",
        "content-length": String(object.size),
      },
    });
  });
