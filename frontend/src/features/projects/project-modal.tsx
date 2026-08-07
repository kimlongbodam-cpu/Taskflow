"use client";

import type { CreateProjectInput, Department, Person } from "@/platform/types";
import { useEffect, useState } from "react";

interface ProjectModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (input: CreateProjectInput) => Promise<void>;
  members: Person[];
  departments: Department[];
}

export function ProjectModal({
  open,
  onClose,
  onCreate,
  members,
  departments,
}: ProjectModalProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [ownerId, setOwnerId] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [dueAt, setDueAt] = useState(defaultDueLocal());
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (members.length > 0 && !ownerId) {
      setOwnerId(members[0].id);
    }
    if (departments.length > 0 && !departmentId) {
      setDepartmentId(departments[0].id);
    }
  }, [open, members, ownerId, departments, departmentId]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  async function submit() {
    if (!name.trim() || submitting) return;
    setSubmitting(true);
    try {
      await onCreate({
        name: name.trim(),
        description: description.trim() || undefined,
        ownerId: ownerId || undefined,
        departmentId: departmentId || undefined,
        dueAt: dueAt ? new Date(dueAt).toISOString() : undefined,
      });
      setName("");
      setDescription("");
      setDepartmentId(departments[0]?.id ?? "");
      setDueAt(defaultDueLocal());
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
      <section
        className="task-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-project-title"
      >
        <header>
          <div>
            <span className="eyebrow">Dự án mới</span>
            <h2 id="create-project-title">Tạo dự án</h2>
          </div>
          <button type="button" className="modal-close" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="modal-body">
          <label className="field">
            <span>Tên dự án</span>
            <input
              autoFocus
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Ví dụ: Website bán hàng Tân Phú"
            />
          </label>
          <label className="field">
            <span>Mô tả</span>
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Mục tiêu, phạm vi, ghi chú..."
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
            {departments.length === 0 ? (
              <small className="field-hint">
                Chưa có phòng ban — tạo trong Cài đặt trước.
              </small>
            ) : null}
          </label>
          <div className="field-grid">
            <label className="field">
              <span>Owner</span>
              <select
                value={ownerId}
                onChange={(event) => setOwnerId(event.target.value)}
              >
                {members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Deadline</span>
              <input
                type="datetime-local"
                value={dueAt}
                onChange={(event) => setDueAt(event.target.value)}
              />
            </label>
          </div>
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
            {submitting ? "Đang tạo…" : "Tạo dự án"}
          </button>
        </footer>
      </section>
    </div>
  );
}

function defaultDueLocal() {
  const date = new Date();
  date.setDate(date.getDate() + 30);
  date.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
