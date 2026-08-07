"use client";

import type { Person } from "@/platform/types";
import { Avatar } from "@/shared/components/ui";
import { Icon } from "@/shared/components/icon";
import { useEffect, useState } from "react";

interface CreateChannelModalProps {
  open: boolean;
  members: Person[];
  currentUserId?: string | null;
  onClose: () => void;
  onCreate: (input: {
    name: string;
    memberIds: string[];
  }) => Promise<void>;
}

export function CreateChannelModal({
  open,
  members,
  currentUserId,
  onClose,
  onCreate,
}: CreateChannelModalProps) {
  const [name, setName] = useState("");
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName("");
    // Pre-select nobody else; creator is always added on server.
    setMemberIds([]);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const selectable = members.filter((m) => m.id !== currentUserId);

  function toggle(id: string) {
    setMemberIds((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id],
    );
  }

  async function submit() {
    if (!name.trim() || submitting) return;
    setSubmitting(true);
    try {
      await onCreate({
        name: name.trim(),
        memberIds,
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
            <span className="eyebrow">Chat</span>
            <h2>Tạo nhóm chat</h2>
          </div>
          <button type="button" className="modal-close" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="modal-body">
          <label className="field">
            <span>Tên nhóm</span>
            <input
              autoFocus
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Ví dụ: dự-án-website hoặc team marketing"
            />
          </label>
          <div className="field">
            <span>
              Thành viên ({memberIds.length} chọn · bạn luôn được thêm)
            </span>
            <div className="assignee-picker">
              {selectable.length === 0 ? (
                <p className="field-hint">Chưa có thành viên khác trong org.</p>
              ) : (
                selectable.map((person) => {
                  const selected = memberIds.includes(person.id);
                  return (
                    <button
                      type="button"
                      key={person.id}
                      className={selected ? "selected" : ""}
                      onClick={() => toggle(person.id)}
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
            {submitting ? "Đang tạo…" : "Tạo nhóm"}
          </button>
        </footer>
      </section>
    </div>
  );
}
