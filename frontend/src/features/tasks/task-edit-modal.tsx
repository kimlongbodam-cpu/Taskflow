"use client";

import { getTaskRequest } from "@/platform/api/tasks-api";
import { useAuth } from "@/platform/auth/auth-provider";
import { mapApiTaskToUi, STATUS_LABEL, STATUS_ORDER } from "@/platform/tasks/map-task";
import type {
  Person,
  Priority,
  Project,
  Task,
  TaskStatus,
} from "@/platform/types";
import { Avatar } from "@/shared/components/ui";
import { Icon } from "@/shared/components/icon";
import { TaskExtrasPanel } from "@/features/tasks/task-extras-panel";
import { useEffect, useRef, useState } from "react";

export interface TaskEditPayload {
  title: string;
  /** Empty string clears the description. */
  description: string;
  priority: Priority;
  status: TaskStatus;
  /** null clears the deadline. */
  dueAt: string | null;
  projectId: string | null;
  assigneeIds: string[];
}

interface TaskEditModalProps {
  open: boolean;
  task: Task | null;
  members: Person[];
  projects: Project[];
  onClose: () => void;
  onSave: (taskId: string, version: number, input: TaskEditPayload) => Promise<void>;
  onDelete?: (taskId: string) => Promise<void>;
  /** Only the creator or an Admin/Manager may delete. */
  canDelete?: (task: Task) => boolean;
  onToast?: (message: string) => void;
  onTaskLocalUpdate?: (task: Task) => void;
}

export function TaskEditModal({
  open,
  task,
  members,
  projects,
  onClose,
  onSave,
  onDelete,
  canDelete,
  onToast,
  onTaskLocalUpdate,
}: TaskEditModalProps) {
  const { user } = useAuth();
  const userId = user?.id;
  // Latest props without re-running the load effect on every parent render.
  const latest = useRef({ task, onTaskLocalUpdate, userId });
  latest.current = { task, onTaskLocalUpdate, userId };
  const taskId = task?.id;
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<Priority>("P3");
  const [status, setStatus] = useState<TaskStatus>("new");
  const [dueAt, setDueAt] = useState("");
  const [projectId, setProjectId] = useState("");
  const [assigneeIds, setAssigneeIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [detail, setDetail] = useState<Task | null>(null);

  useEffect(() => {
    const { task, onTaskLocalUpdate, userId } = latest.current;
    if (!open || !task) return;
    setTitle(task.title);
    setDescription(task.description ?? "");
    setPriority(task.priority);
    setStatus(task.status);
    setDueAt(toLocalInput(task.dueAt));
    setProjectId(task.projectId ?? "");
    setAssigneeIds(task.assignees.map((a) => a.id));
    setDetail(task);
    // Load full detail (checklist, labels, comments, files)
    void getTaskRequest(task.id)
      .then((res) => {
        const full = mapApiTaskToUi(res.data, userId);
        setDetail(full);
        onTaskLocalUpdate?.(full);
      })
      .catch(() => {
        /* keep list snapshot */
      });
  }, [open, taskId]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open || !task) return null;

  const currentTask = detail ?? task;

  function toggleAssignee(person: Person) {
    setAssigneeIds((current) =>
      current.includes(person.id)
        ? current.filter((id) => id !== person.id)
        : [...current, person.id],
    );
  }

  async function submit() {
    if (!title.trim() || submitting) return;
    setSubmitting(true);
    try {
      await onSave(currentTask.id, currentTask.version, {
        title: title.trim(),
        description: description.trim(),
        priority,
        status,
        dueAt: dueAt ? new Date(dueAt).toISOString() : null,
        projectId: projectId || null,
        assigneeIds,
      });
      onClose();
    } catch {
      // parent toast
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (!onDelete || deleting) return;
    const ok = window.confirm(`Xóa task “${currentTask.title}”?`);
    if (!ok) return;
    setDeleting(true);
    try {
      await onDelete(currentTask.id);
      onClose();
    } catch {
      // parent toast
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="task-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-task-title"
      >
        <header>
          <div>
            <span className="eyebrow">Chỉnh sửa · {task.code}</span>
            <h2 id="edit-task-title">Cập nhật task</h2>
          </div>
          <button type="button" className="modal-close" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="modal-body">
          <label className="field">
            <span>Tiêu đề</span>
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>

          <div className="field">
            <span>Giao cho</span>
            <div className="assignee-picker">
              {members.map((person) => {
                const selected = assigneeIds.includes(person.id);
                return (
                  <button
                    type="button"
                    className={selected ? "selected" : ""}
                    key={person.id}
                    onClick={() => toggleAssignee(person)}
                  >
                    <Avatar person={person} size="sm" />
                    {person.name}
                    {selected ? <Icon name="check" size={13} /> : null}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="field-grid">
            <label className="field">
              <span>Trạng thái</span>
              <select
                value={status}
                onChange={(event) =>
                  setStatus(event.target.value as TaskStatus)
                }
              >
                {STATUS_ORDER.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Độ ưu tiên</span>
              <select
                value={priority}
                onChange={(event) =>
                  setPriority(event.target.value as Priority)
                }
              >
                <option value="P1">P1 · Khẩn cấp</option>
                <option value="P2">P2 · Cao</option>
                <option value="P3">P3 · Trung bình</option>
                <option value="P4">P4 · Thấp</option>
              </select>
            </label>
          </div>

          <div className="field-grid">
            <label className="field">
              <span>Hạn chót (để trống = không hạn)</span>
              <input
                type="datetime-local"
                value={dueAt}
                onChange={(event) => setDueAt(event.target.value)}
              />
            </label>
            <label className="field">
              <span>Dự án</span>
              <select
                value={projectId}
                onChange={(event) => setProjectId(event.target.value)}
              >
                <option value="">Không thuộc dự án</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="field">
            <span>Mô tả</span>
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>

          <TaskExtrasPanel
            task={currentTask}
            members={members}
            onToast={onToast ?? (() => undefined)}
            onTaskPatch={(patch) => {
              // Notify the parent outside the state updater (no setState during render).
              const next = { ...(detail ?? currentTask), ...patch };
              setDetail(next);
              onTaskLocalUpdate?.(next);
            }}
          />
        </div>
        <footer className="task-edit-footer">
          {onDelete && (canDelete?.(currentTask) ?? true) ? (
            <button
              type="button"
              className="button button-secondary"
              onClick={() => void handleDelete()}
              disabled={deleting}
            >
              {deleting ? "Đang xóa…" : "Xóa"}
            </button>
          ) : (
            <span />
          )}
          <div className="task-edit-footer-right">
            <button
              type="button"
              className="button button-secondary"
              onClick={onClose}
            >
              Hủy
            </button>
            <button
              type="button"
              className="button button-primary"
              disabled={
                !title.trim() || submitting
              }
              onClick={() => void submit()}
            >
              {submitting ? "Đang lưu…" : "Lưu"}
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}

function toLocalInput(iso?: string) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
