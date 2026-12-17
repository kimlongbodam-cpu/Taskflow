"use client";

import {
  addChecklistItem,
  addLinkAttachment,
  addComment,
  deleteAttachment,
  deleteChecklistItem,
  listLabels,
  setTaskLabels,
  updateChecklistItem,
  uploadAttachment,
  attachmentDownloadUrl,
} from "@/platform/api/task-extras-api";
import { formatApiError, logApiError } from "@/platform/api/format-api-error";
import { readSession } from "@/platform/auth/session";
import type {
  Person,
  Task,
  TaskAttachment,
  TaskChecklistItem,
  TaskComment,
  TaskLabel,
} from "@/platform/types";
import { Avatar } from "@/shared/components/ui";
import { Icon } from "@/shared/components/icon";
import { useCallback, useEffect, useState } from "react";

export function TaskExtrasPanel({
  task,
  members,
  onToast,
  onTaskPatch,
}: {
  task: Task;
  members: Person[];
  onToast: (msg: string) => void;
  /** Merge partial task fields after local mutations */
  onTaskPatch: (patch: Partial<Task>) => void;
}) {
  const [checklist, setChecklist] = useState<TaskChecklistItem[]>(
    task.checklist ?? [],
  );
  const [labels, setLabels] = useState<TaskLabel[]>(task.labels ?? []);
  const [allLabels, setAllLabels] = useState<TaskLabel[]>([]);
  const [comments, setComments] = useState<TaskComment[]>(task.comments ?? []);
  const [attachments, setAttachments] = useState<TaskAttachment[]>(
    task.attachments ?? [],
  );
  const [checkTitle, setCheckTitle] = useState("");
  const [commentBody, setCommentBody] = useState("");
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkLabel, setLinkLabel] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setChecklist(task.checklist ?? []);
    setLabels(task.labels ?? []);
    setComments(task.comments ?? []);
    setAttachments(task.attachments ?? []);
  }, [task.id, task.checklist, task.labels, task.comments, task.attachments]);

  const loadOrgLabels = useCallback(async () => {
    try {
      const { data } = await listLabels();
      setAllLabels(data);
    } catch (error) {
      logApiError(error, "labels");
    }
  }, []);

  useEffect(() => {
    void loadOrgLabels();
  }, [loadOrgLabels]);

  async function handleAddCheck() {
    const title = checkTitle.trim();
    if (!title || busy) return;
    setBusy(true);
    try {
      const { data } = await addChecklistItem(task.id, title);
      const next = [...checklist, data];
      setChecklist(next);
      setCheckTitle("");
      onTaskPatch({ checklist: next });
    } catch (error) {
      onToast(formatApiError(error, "Không thêm checklist"));
    } finally {
      setBusy(false);
    }
  }

  async function toggleCheck(item: TaskChecklistItem) {
    try {
      const { data } = await updateChecklistItem(task.id, item.id, {
        isDone: !item.isDone,
      });
      const next = checklist.map((c) => (c.id === item.id ? data : c));
      setChecklist(next);
      const done = next.filter((c) => c.isDone).length;
      const progress =
        next.length > 0
          ? Math.round((done / next.length) * 100)
          : task.progress;
      onTaskPatch({ checklist: next, progress });
    } catch (error) {
      onToast(formatApiError(error, "Không cập nhật checklist"));
    }
  }

  async function removeCheck(itemId: string) {
    try {
      await deleteChecklistItem(task.id, itemId);
      const next = checklist.filter((c) => c.id !== itemId);
      setChecklist(next);
      onTaskPatch({ checklist: next });
    } catch (error) {
      onToast(formatApiError(error, "Không xóa checklist"));
    }
  }

  async function toggleLabel(label: TaskLabel) {
    const selected = labels.some((l) => l.id === label.id);
    const nextIds = selected
      ? labels.filter((l) => l.id !== label.id).map((l) => l.id)
      : [...labels.map((l) => l.id), label.id];
    try {
      const { data } = await setTaskLabels(task.id, nextIds);
      setLabels(data);
      onTaskPatch({ labels: data });
    } catch (error) {
      onToast(formatApiError(error, "Không gán nhãn"));
    }
  }

  async function handleComment() {
    const body = commentBody.trim();
    if (!body || busy) return;
    setBusy(true);
    try {
      const { data } = await addComment(task.id, body);
      const next = [...comments, data];
      setComments(next);
      setCommentBody("");
      onTaskPatch({ comments: next });
      onToast("Đã gửi bình luận");
    } catch (error) {
      onToast(formatApiError(error, "Không gửi bình luận"));
    } finally {
      setBusy(false);
    }
  }

  async function handleUpload(fileList: FileList | null) {
    const file = fileList?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const data = await uploadAttachment(task.id, file);
      const next = [data, ...attachments];
      setAttachments(next);
      onTaskPatch({ attachments: next });
      onToast(`Đã đính kèm ${data.fileName}`);
    } catch (error) {
      onToast(error instanceof Error ? error.message : "Upload thất bại");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddLink() {
    let url = linkUrl.trim();
    if (!url || busy) return;
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
    setBusy(true);
    try {
      const { data } = await addLinkAttachment(task.id, {
        url,
        label: linkLabel.trim() || undefined,
      });
      const next = [data, ...attachments];
      setAttachments(next);
      onTaskPatch({ attachments: next });
      setLinkUrl("");
      setLinkLabel("");
      setLinkOpen(false);
      onToast("Đã thêm link");
    } catch (error) {
      onToast(formatApiError(error, "Không thêm được link"));
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteFile(id: string) {
    try {
      await deleteAttachment(task.id, id);
      const next = attachments.filter((a) => a.id !== id);
      setAttachments(next);
      onTaskPatch({ attachments: next });
    } catch (error) {
      onToast(formatApiError(error, "Không xóa file"));
    }
  }

  function insertMention(person: Person) {
    setCommentBody((c) => {
      const base = c.endsWith(" ") || c.length === 0 ? c : `${c} `;
      return `${base}@${person.name} `;
    });
  }

  function downloadAttachment(att: TaskAttachment) {
    const session = readSession();
    const url = attachmentDownloadUrl(att.id);
    void fetch(url, {
      headers: {
        Authorization: session.accessToken
          ? `Bearer ${session.accessToken}`
          : "",
        "X-Organization-Id": session.organizationId ?? "",
      },
    })
      .then(async (res) => {
        if (!res.ok) throw new Error("Tải file thất bại");
        const blob = await res.blob();
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = att.fileName;
        a.click();
        URL.revokeObjectURL(a.href);
      })
      .catch(() => onToast("Không tải được file"));
  }

  const checkDone = checklist.filter((c) => c.isDone).length;

  return (
    <div className="task-extras">
      {/* Labels */}
      <div className="field">
        <span>Nhãn</span>
        <div className="label-picker">
          {allLabels.length === 0 ? (
            <p className="field-hint">Chưa có nhãn org.</p>
          ) : (
            allLabels.map((label) => {
              const on = labels.some((l) => l.id === label.id);
              return (
                <button
                  type="button"
                  key={label.id}
                  className={`label-chip${on ? " on" : ""}`}
                  style={
                    on
                      ? {
                          background: label.color,
                          borderColor: label.color,
                          color: "#fff",
                        }
                      : { borderColor: label.color, color: label.color }
                  }
                  onClick={() => void toggleLabel(label)}
                >
                  {label.name}
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Checklist */}
      <div className="field">
        <span>
          Checklist ({checkDone}/{checklist.length})
        </span>
        <ul className="checklist-list">
          {checklist.map((item) => (
            <li key={item.id} className={item.isDone ? "done" : ""}>
              <label>
                <input
                  type="checkbox"
                  checked={item.isDone}
                  onChange={() => void toggleCheck(item)}
                />
                <span>{item.title}</span>
              </label>
              <button
                type="button"
                className="checklist-remove"
                onClick={() => void removeCheck(item.id)}
                aria-label="Xóa"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
        <div className="inline-add-row">
          <input
            value={checkTitle}
            onChange={(e) => setCheckTitle(e.target.value)}
            placeholder="Thêm mục checklist…"
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void handleAddCheck();
              }
            }}
          />
          <button
            type="button"
            className="button button-secondary button-sm"
            disabled={!checkTitle.trim() || busy}
            onClick={() => void handleAddCheck()}
          >
            Thêm
          </button>
        </div>
      </div>

      {/* Attachments */}
      <div className="field">
        <span>File & link đính kèm</span>
        <ul className="attachment-list">
          {attachments.length === 0 ? (
            <li className="field-hint">Chưa có file hay link.</li>
          ) : (
            attachments.map((att) => (
              <li key={att.id}>
                {att.url ? (
                  <a
                    className="attachment-link"
                    href={att.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={att.url}
                  >
                    🔗 {att.fileName}
                  </a>
                ) : (
                  <button
                    type="button"
                    className="attachment-link"
                    onClick={() => downloadAttachment(att)}
                  >
                    📎 {att.fileName}
                    <small>
                      {" "}
                      ({Math.max(1, Math.round(att.sizeBytes / 1024))} KB)
                    </small>
                  </button>
                )}
                <button
                  type="button"
                  className="checklist-remove"
                  onClick={() => void handleDeleteFile(att.id)}
                >
                  ×
                </button>
              </li>
            ))
          )}
        </ul>
        {linkOpen ? (
          <div className="attachment-link-form">
            <input
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="Dán link: Google Drive, Canva, bài đăng…"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void handleAddLink();
                }
              }}
            />
            <input
              value={linkLabel}
              onChange={(e) => setLinkLabel(e.target.value)}
              placeholder="Tên hiển thị (không bắt buộc)"
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void handleAddLink();
                }
              }}
            />
            <div className="attachment-link-actions">
              <button
                type="button"
                className="button button-secondary button-sm"
                onClick={() => setLinkOpen(false)}
              >
                Hủy
              </button>
              <button
                type="button"
                className="button button-primary button-sm"
                disabled={!linkUrl.trim() || busy}
                onClick={() => void handleAddLink()}
              >
                Thêm link
              </button>
            </div>
          </div>
        ) : null}
        <div className="attachment-buttons">
          <label className="button button-secondary button-sm file-upload-btn">
            Chọn file…
            <input
              type="file"
              hidden
              disabled={busy}
              onChange={(e) => {
                void handleUpload(e.target.files);
                e.target.value = "";
              }}
            />
          </label>
          {!linkOpen ? (
            <button
              type="button"
              className="button button-secondary button-sm"
              onClick={() => setLinkOpen(true)}
            >
              🔗 Thêm link
            </button>
          ) : null}
        </div>
      </div>

      {/* Comments */}
      <div className="field">
        <span>Bình luận · @mention</span>
        <div className="comment-list">
          {comments.length === 0 ? (
            <p className="field-hint">Chưa có bình luận.</p>
          ) : (
            comments.map((c) => (
              <article className="comment-item" key={c.id}>
                <Avatar person={personLite(c.author)} size="sm" />
                <div>
                  <header>
                    <strong>{c.author.name}</strong>
                    <time>{new Date(c.createdAt).toLocaleString("vi-VN")}</time>
                  </header>
                  <p>{renderMentions(c.body)}</p>
                  {c.mentionedUserIds?.length ? (
                    <small className="mention-meta">
                      Mention: {c.mentionedUserIds.length} người
                    </small>
                  ) : null}
                </div>
              </article>
            ))
          )}
        </div>
        <div className="mention-chips">
          {members.slice(0, 8).map((m) => (
            <button
              type="button"
              key={m.id}
              className="button button-ghost button-sm"
              onClick={() => insertMention(m)}
            >
              @{m.name.split(" ").slice(-1)[0]}
            </button>
          ))}
        </div>
        <textarea
          value={commentBody}
          onChange={(e) => setCommentBody(e.target.value)}
          placeholder="Viết bình luận… dùng @Tên để mention"
          rows={2}
        />
        <button
          type="button"
          className="button button-primary button-sm"
          style={{ marginTop: 8 }}
          disabled={!commentBody.trim() || busy}
          onClick={() => void handleComment()}
        >
          <Icon name="send" size={13} /> Gửi bình luận
        </button>
      </div>
    </div>
  );
}

function personLite(u: {
  id: string;
  name: string;
  email?: string;
  avatar?: string | null;
}): Person {
  const parts = u.name.trim().split(/\s+/);
  const initials =
    parts.length >= 2
      ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
      : u.name.slice(0, 2).toUpperCase();
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    initials,
    color: "#44493c",
  };
}

function renderMentions(body: string) {
  // simple highlight of @tokens
  const parts = body.split(/(@[\wÀ-ỹ. ]{1,40})/gu);
  return parts.map((part, i) =>
    part.startsWith("@") ? (
      <strong key={i} className="mention-token">
        {part}
      </strong>
    ) : (
      <span key={i}>{part}</span>
    ),
  );
}
