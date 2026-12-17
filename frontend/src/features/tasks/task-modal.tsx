"use client";

import { Icon } from "@/shared/components/icon";
import { Avatar } from "@/shared/components/ui";
import type { CreateTaskInput, Person, Priority, Project } from "@/platform/types";
import { useEffect, useState } from "react";

interface TaskModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (input: CreateTaskInput) => Promise<void>;
  members: Person[];
  projects: Project[];
  /** Pre-select project when opening from Projects screen */
  defaultProjectId?: string | null;
}

export function TaskModal({
  open,
  onClose,
  onCreate,
  members,
  projects,
  defaultProjectId,
}: TaskModalProps) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [assigneeIds, setAssigneeIds] = useState<string[]>([]);
  const [projectId, setProjectId] = useState("");
  const [milestoneId, setMilestoneId] = useState(AUTO_MILESTONE);
  const [priority, setPriority] = useState<Priority>("P2");
  const [dueAt, setDueAt] = useState(defaultDueLocal());
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (members.length > 0 && assigneeIds.length === 0) {
      setAssigneeIds([members[0].id]);
    }
    if (defaultProjectId) {
      setProjectId(defaultProjectId);
    }
  }, [open, members, assigneeIds.length, defaultProjectId]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, open]);

  if (!open) return null;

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
      const dueIso = dueAt ? new Date(dueAt).toISOString() : undefined;
      await onCreate({
        title: title.trim(),
        description: description.trim() || undefined,
        priority,
        dueAt: dueIso,
        assigneeIds,
        projectId: projectId || undefined,
        milestoneId: !projectId || milestoneId === AUTO_MILESTONE
          ? undefined
          : milestoneId || null,
      });
      setTitle("");
      setDescription("");
      setAssigneeIds(members[0] ? [members[0].id] : []);
      setProjectId(defaultProjectId ?? "");
      setMilestoneId(AUTO_MILESTONE);
      setPriority("P2");
      setDueAt(defaultDueLocal());
    } catch {
      // parent shows toast
    } finally {
      setSubmitting(false);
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
        aria-labelledby="create-task-title"
      >
        <header>
          <div>
            <span className="eyebrow">Công việc mới</span>
            <h2 id="create-task-title">Tạo & giao task</h2>
          </div>
          <button className="modal-close" onClick={onClose} aria-label="Đóng">
            ×
          </button>
        </header>
        <div className="modal-body">
          <label className="field">
            <span>Tiêu đề</span>
            <input
              autoFocus
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Ví dụ: Gửi báo giá khách Hoàng Gia"
            />
          </label>

          <div className="reminder-suggestion">
            <span>
              <Icon name="sparkles" size={18} />
            </span>
            <div>
              <strong>Lịch nhắc đề xuất</strong>
              <p>
                Trước deadline 1 ngày và 2 giờ (sẽ kích hoạt khi module
                reminder sẵn sàng). AI không tự chọn người nhận.
              </p>
            </div>
          </div>

          <div className="field">
            <span>Giao cho</span>
            <div className="assignee-picker">
              {members.length === 0 ? (
                <p className="field-hint">Chưa tải được thành viên tổ chức</p>
              ) : (
                members.map((person) => {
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
                })
              )}
            </div>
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
            {projects.length === 0 ? (
              <small className="field-hint">
                Chưa có dự án — tạo ở mục Dự án trước nếu cần gắn.
              </small>
            ) : null}
          </label>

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
              {milestoneId === AUTO_MILESTONE ? (
                <small className="field-hint">
                  Gắn vào milestone chưa xong gần nhất có hạn sau hạn task;
                  nếu không có, tự tạo milestone theo tuần.
                </small>
              ) : null}
            </label>
          ) : null}

          <label className="field">
            <span>Mô tả</span>
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Chi tiết, checklist, link tài liệu..."
            />
          </label>
        </div>
        <footer>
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
            {submitting ? "Đang tạo…" : "Tạo & giao việc"}
          </button>
        </footer>
      </section>
    </div>
  );
}

const AUTO_MILESTONE = "__auto__";

function defaultDueLocal() {
  const date = new Date();
  date.setDate(date.getDate() + 3);
  date.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
