"use client";

import { PROJECT_STATUS_LABEL } from "@/platform/projects/map-project";
import type { CreateProjectInput, Person, Project, ProjectStatusApi } from "@/platform/types";
import { useEffect, useState } from "react";

export interface ProjectFormValues extends CreateProjectInput {
  status: ProjectStatusApi;
}

interface ProjectFormModalProps {
  open: boolean;
  /** Editing when given, creating otherwise. */
  project?: Project | null;
  members: Person[];
  currentUserId?: string;
  onClose: () => void;
  onSubmit: (values: ProjectFormValues) => Promise<void>;
}

function toDateInput(iso?: string) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function ProjectFormModal({ open, project, members, currentUserId, onClose, onSubmit }: ProjectFormModalProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [ownerId, setOwnerId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [status, setStatus] = useState<ProjectStatusApi>("ACTIVE");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(project?.name ?? "");
    setDescription(project?.description ?? "");
    setOwnerId(project?.owner.id ?? currentUserId ?? members[0]?.id ?? "");
    setDueDate(toDateInput(project?.dueAt));
    setStatus(project?.status ?? "ACTIVE");
  }, [open, project, currentUserId, members]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  async function submit() {
    if (name.trim().length < 2 || submitting) return;
    setSubmitting(true);
    try {
      await onSubmit({
        name: name.trim(),
        description: description.trim(),
        ownerId: ownerId || undefined,
        // End of the chosen day, local time.
        dueAt: dueDate ? new Date(`${dueDate}T23:59:00`).toISOString() : undefined,
        status,
      });
      onClose();
    } catch {
      // parent shows the toast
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
      <section className="task-modal" role="dialog" aria-modal="true" aria-labelledby="project-form-title">
        <header>
          <div>
            <span className="eyebrow">{project ? "Sửa dự án" : "Dự án mới"}</span>
            <h2 id="project-form-title">{project ? project.name : "Tạo dự án"}</h2>
          </div>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Đóng">
            ×
          </button>
        </header>
        <div className="modal-body">
          <label className="field">
            <span>Tên dự án</span>
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Ví dụ: Website mới" />
          </label>
          <label className="field">
            <span>Mô tả</span>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Mục tiêu, phạm vi, ghi chú..." />
          </label>
          <div className="field-grid">
            <label className="field">
              <span>Người phụ trách</span>
              <select value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Hạn chót (không bắt buộc)</span>
              <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </label>
          </div>
          {project ? (
            <label className="field">
              <span>Trạng thái</span>
              <select value={status} onChange={(e) => setStatus(e.target.value as ProjectStatusApi)}>
                {(Object.keys(PROJECT_STATUS_LABEL) as ProjectStatusApi[]).map((s) => (
                  <option key={s} value={s}>
                    {PROJECT_STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
        <footer>
          <button type="button" className="button button-secondary" onClick={onClose}>
            Hủy
          </button>
          <button type="button" className="button button-primary" disabled={name.trim().length < 2 || submitting} onClick={() => void submit()}>
            {submitting ? "Đang lưu…" : project ? "Lưu thay đổi" : "Tạo dự án"}
          </button>
        </footer>
      </section>
    </div>
  );
}
