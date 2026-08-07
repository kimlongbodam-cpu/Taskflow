"use client";

import type {
  Department,
  Project,
  ProjectHealthApi,
  ProjectStatusApi,
} from "@/platform/types";
import { useEffect, useState } from "react";

export interface ProjectEditInput {
  name: string;
  description?: string;
  dueAt?: string;
  departmentId?: string | null;
  status?: ProjectStatusApi;
  health?: ProjectHealthApi;
}

interface ProjectEditModalProps {
  open: boolean;
  project: Project | null;
  departments: Department[];
  onClose: () => void;
  onSave: (input: ProjectEditInput) => Promise<void>;
}

export function ProjectEditModal({
  open,
  project,
  departments,
  onClose,
  onSave,
}: ProjectEditModalProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [status, setStatus] = useState<ProjectStatusApi>("ACTIVE");
  const [health, setHealth] = useState<ProjectHealthApi>("ON_TRACK");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open || !project) return;
    setName(project.name);
    setDescription(project.description ?? "");
    setDueAt(toLocalInput(project.dueAt));
    setDepartmentId(project.departmentId ?? "");
    setStatus(project.status ?? "ACTIVE");
    setHealth(
      project.health === "risk"
        ? "RISK"
        : project.health === "done"
          ? "ON_TRACK"
          : "ON_TRACK",
    );
  }, [open, project]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open || !project) return null;

  async function submit() {
    if (!name.trim() || submitting) return;
    setSubmitting(true);
    try {
      await onSave({
        name: name.trim(),
        description: description.trim() || undefined,
        dueAt: dueAt ? new Date(dueAt).toISOString() : undefined,
        departmentId: departmentId || null,
        status,
        health,
      });
      onClose();
    } catch {
      // parent toast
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
      <section className="task-modal" role="dialog" aria-modal="true">
        <header>
          <div>
            <span className="eyebrow">Chỉnh sửa</span>
            <h2>Cập nhật dự án</h2>
          </div>
          <button type="button" className="modal-close" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="modal-body">
          <label className="field">
            <span>Tên dự án</span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label className="field">
            <span>Mô tả</span>
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>
          <label className="field">
            <span>Phòng ban</span>
            <select
              value={departmentId}
              onChange={(event) => setDepartmentId(event.target.value)}
            >
              <option value="">— Chưa gán phòng ban —</option>
              {departments.map((dept) => (
                <option key={dept.id} value={dept.id}>
                  {dept.name}
                </option>
              ))}
            </select>
          </label>
          <div className="field-grid">
            <label className="field">
              <span>Trạng thái</span>
              <select
                value={status}
                onChange={(event) =>
                  setStatus(event.target.value as ProjectStatusApi)
                }
              >
                <option value="ACTIVE">Đang chạy</option>
                <option value="PAUSED">Tạm dừng</option>
                <option value="DONE">Hoàn thành</option>
              </select>
            </label>
            <label className="field">
              <span>Sức khỏe</span>
              <select
                value={health}
                onChange={(event) =>
                  setHealth(event.target.value as ProjectHealthApi)
                }
              >
                <option value="ON_TRACK">Đúng tiến độ</option>
                <option value="RISK">Rủi ro</option>
                <option value="LATE">Trễ</option>
              </select>
            </label>
          </div>
          <label className="field">
            <span>Deadline</span>
            <input
              type="datetime-local"
              value={dueAt}
              onChange={(event) => setDueAt(event.target.value)}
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
            disabled={!name.trim() || submitting}
            onClick={() => void submit()}
          >
            {submitting ? "Đang lưu…" : "Lưu thay đổi"}
          </button>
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
