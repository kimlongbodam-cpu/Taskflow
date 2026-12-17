"use client";

import { getTaskRequest } from "@/platform/api/tasks-api";
import { mapApiTaskToUi } from "@/platform/tasks/map-task";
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
import { TaskResultsPanel } from "@/features/tasks/task-results-panel";
import { useEffect, useState } from "react";

export interface TaskEditPayload {
  title: string;
  description?: string;
  priority: Priority;
  status: TaskStatus;
  dueAt?: string;
  projectId: string | null;
  /** undefined = unchanged (API may re-pick on deadline/project change) */
  milestoneId?: string | null;
  autoMilestone?: boolean;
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
  onToast,
  onTaskLocalUpdate,
}: TaskEditModalProps) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<Priority>("P3");
  const [status, setStatus] = useState<TaskStatus>("new");
  const [dueAt, setDueAt] = useState("");
  const [projectId, setProjectId] = useState("");
  const [milestoneId, setMilestoneId] = useState("");
  const [assigneeIds, setAssigneeIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [detail, setDetail] = useState<Task | null>(null);

  useEffect(() => {
    if (!open || !task) return;
    setTitle(task.title);
    setDescription(task.description ?? "");
    setPriority(task.priority);
    setStatus(task.status);
    setDueAt(toLocalInput(task.dueAt));
    setProjectId(task.projectId ?? "");
    setMilestoneId(task.milestoneId ?? "");
    setAssigneeIds(task.assignees.map((a) => a.id));
    setDetail(task);
    // Load full detail (checklist, labels, comments, files)
    void getTaskRequest(task.id)
      .then((res) => {
        const full = mapApiTaskToUi(res.data);
        setDetail(full);
        onTaskLocalUpdate?.(full);
      })
      .catch(() => {
        /* keep list snapshot */
      });
  }, [open, task?.id]);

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
  const milestoneOptions =
    projects.find((project) => project.id === projectId)?.milestones ?? [];

  function toggleAssignee(person: Person) {
    setAssigneeIds((current) =>
      current.includes(person.id)
        ? current.filter((id) => id !== person.id)
        : [...current, person.id],
    );
  }

  async function submit() {
    if (!title.trim() || assigneeIds.length === 0 || submitting) return;
    setSubmitting(true);
    try {
      await onSave(currentTask.id, currentTask.version, {
        title: title.trim(),
        description: description.trim() || undefined,
        priority,
        status,
        dueAt: dueAt ? new Date(dueAt).toISOString() : undefined,
        projectId: projectId || null,
        ...(milestoneId === AUTO_MILESTONE
          ? { autoMilestone: true }
          : milestoneId === (currentTask.milestoneId ?? "") &&
              projectId === (currentTask.projectId ?? "")
            ? {}
            : { milestoneId: (projectId && milestoneId) || null }),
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
    const ok = window.confirm(`Xóa mềm task “${currentTask.title}”?`);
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
                <option value="new">Mới</option>
                <option value="doing">Đang làm</option>
                <option value="review">Chờ duyệt</option>
                <option value="done">Hoàn thành</option>
                <option value="paused">Tạm dừng</option>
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
              <span>Deadline</span>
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
                onChange={(event) => {
                  setProjectId(event.target.value);
                  setMilestoneId(AUTO_MILESTONE);
                }}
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

          {projectId ? (
            <label className="field">
              <span>Milestone</span>
              <select
                value={milestoneId}
                onChange={(event) => setMilestoneId(event.target.value)}
              >
                <option value={AUTO_MILESTONE}>
                  Tự động theo hạn chót
                </option>
                <option value="">Không gắn milestone</option>
                {milestoneOptions.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title} · {item.dueLabel}
                  </option>
                ))}
              </select>
              <small className="field-hint">
                Đổi hạn chót muộn hơn hạn milestone thì task tự chuyển sang
                milestone phù hợp.
              </small>
            </label>
          ) : null}

          <label className="field">
            <span>Mô tả</span>
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>

          <TaskResultsPanel
            taskId={currentTask.id}
            onToast={onToast ?? (() => undefined)}
          />

          <TaskExtrasPanel
            task={currentTask}
            members={members}
            onToast={onToast ?? (() => undefined)}
            onTaskPatch={(patch) => {
              // Update the parent outside the state updater: calling it inside makes React
              // set state on WorkspaceProvider while rendering this modal.
              const next = { ...currentTask, ...patch };
              setDetail(next);
              onTaskLocalUpdate?.(next);
            }}
          />
        </div>
        <footer className="task-edit-footer">
          {onDelete ? (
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
                !title.trim() || assigneeIds.length === 0 || submitting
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

const AUTO_MILESTONE = "__auto__";

function toLocalInput(iso?: string) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
