"use client";

import { useEffect, useState } from "react";

interface MilestoneModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (input: { title: string; dueAt: string }) => Promise<void>;
}

export function MilestoneModal({ open, onClose, onCreate }: MilestoneModalProps) {
  const [title, setTitle] = useState("");
  const [dueAt, setDueAt] = useState(defaultDueLocal());
  const [submitting, setSubmitting] = useState(false);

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
    if (!title.trim() || submitting) return;
    setSubmitting(true);
    try {
      await onCreate({
        title: title.trim(),
        dueAt: new Date(dueAt).toISOString(),
      });
      setTitle("");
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
      <section className="task-modal" role="dialog" aria-modal="true">
        <header>
          <div>
            <span className="eyebrow">Milestone</span>
            <h2>Thêm milestone</h2>
          </div>
          <button type="button" className="modal-close" onClick={onClose}>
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
              placeholder="Ví dụ: Go-live"
            />
          </label>
          <label className="field">
            <span>Hạn</span>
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
            disabled={!title.trim() || submitting}
            onClick={() => void submit()}
          >
            {submitting ? "Đang tạo…" : "Tạo milestone"}
          </button>
        </footer>
      </section>
    </div>
  );
}

function defaultDueLocal() {
  const date = new Date();
  date.setDate(date.getDate() + 14);
  date.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
