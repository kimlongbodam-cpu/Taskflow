"use client";

import type { Person } from "@/platform/types";
import { Avatar } from "@/shared/components/ui";
import { Icon } from "@/shared/components/icon";
import { useEffect, useMemo, useState } from "react";

interface CreateDirectModalProps {
  open: boolean;
  members: Person[];
  currentUserId?: string | null;
  onClose: () => void;
  onCreate: (userId: string) => Promise<void>;
}

export function CreateDirectModal({
  open,
  members,
  currentUserId,
  onClose,
  onCreate,
}: CreateDirectModalProps) {
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setSelectedId(null);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const selectable = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("vi");
    return members
      .filter((m) => m.id !== currentUserId)
      .filter((m) => {
        if (!q) return true;
        return (
          m.name.toLocaleLowerCase("vi").includes(q) ||
          (m.email ?? "").toLocaleLowerCase("vi").includes(q)
        );
      });
  }, [members, currentUserId, query]);

  if (!open) return null;

  async function submit() {
    if (!selectedId || submitting) return;
    setSubmitting(true);
    try {
      await onCreate(selectedId);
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
            <h2>Chat 1-1</h2>
          </div>
          <button type="button" className="modal-close" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="modal-body">
          <label className="field">
            <span>Tìm thành viên</span>
            <input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Tên hoặc email…"
            />
          </label>
          <div className="field">
            <span>Chọn người để nhắn</span>
            <div className="assignee-picker">
              {selectable.length === 0 ? (
                <p className="field-hint">Không có thành viên phù hợp.</p>
              ) : (
                selectable.map((person) => {
                  const selected = selectedId === person.id;
                  return (
                    <button
                      type="button"
                      key={person.id}
                      className={selected ? "selected" : ""}
                      onClick={() => setSelectedId(person.id)}
                    >
                      <Avatar person={person} size="sm" />
                      <span>
                        {person.name}
                        {person.email ? (
                          <small
                            style={{
                              display: "block",
                              opacity: 0.65,
                              fontSize: 10,
                            }}
                          >
                            {person.email}
                          </small>
                        ) : null}
                      </span>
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
            disabled={!selectedId || submitting}
            onClick={() => void submit()}
          >
            {submitting ? "Đang mở…" : "Bắt đầu chat"}
          </button>
        </footer>
      </section>
    </div>
  );
}
