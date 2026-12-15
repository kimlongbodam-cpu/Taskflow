"use client";

import { formatApiError } from "@/platform/api/format-api-error";
import {
  type ApiKeyInfo,
  createApiKey,
  fetchApiKeys,
  revokeApiKey,
} from "@/platform/api/org-api";
import { Icon } from "@/shared/components/icon";
import { StatusBadge } from "@/shared/components/ui";
import { useCallback, useEffect, useState } from "react";

function formatTime(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
  });
}

/** Admin-only panel: keys that let other systems push tasks through the API. */
export function ApiKeysPanel({ onToast }: { onToast: (message: string) => void }) {
  const [keys, setKeys] = useState<ApiKeyInfo[]>([]);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [newKey, setNewKey] = useState<{ name: string; key: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setKeys((await fetchApiKeys()).data);
    } catch (error) {
      onToast(formatApiError(error, "Không tải được API key"));
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreate() {
    const trimmed = name.trim();
    if (!trimmed) {
      onToast("Hãy đặt tên cho key, ví dụ: Script đồng bộ Google Sheet");
      return;
    }
    setCreating(true);
    try {
      const { data: created } = await createApiKey(trimmed);
      setNewKey({ name: created.name, key: created.key });
      setName("");
      await load();
    } catch (error) {
      onToast(formatApiError(error, "Không tạo được API key"));
    } finally {
      setCreating(false);
    }
  }

  async function handleRevoke(key: ApiKeyInfo) {
    if (!window.confirm(`Thu hồi key "${key.name}"? Hệ thống đang dùng key này sẽ không đẩy dữ liệu được nữa.`)) {
      return;
    }
    try {
      await revokeApiKey(key.id);
      onToast("Đã thu hồi key");
      await load();
    } catch (error) {
      onToast(formatApiError(error, "Không thu hồi được key"));
    }
  }

  return (
    <section className="panel settings-wide">
      <header className="section-header panel-header">
        <div className="section-title">
          <Icon name="send" size={17} />
          <h2>API key — đẩy dữ liệu từ hệ thống khác</h2>
        </div>
      </header>

      <div className="settings-form">
        <p className="field-hint">
          Dùng key trong header <code>X-Api-Key</code> để gọi{" "}
          <code>POST /api/v1/import/tasks</code> hoặc các API task khác. Key có quyền như người tạo ra
          nó; xem hướng dẫn trong README.
        </p>

        {newKey ? (
          <div className="inline-banner success" role="status">
            <span>
              Key <strong>{newKey.name}</strong>: <code>{newKey.key}</code>. Hãy lưu lại ngay — key sẽ
              không hiện lại.
            </span>
            <button
              type="button"
              className="button button-secondary button-sm"
              onClick={() => {
                void navigator.clipboard?.writeText(newKey.key);
                onToast("Đã chép key");
              }}
            >
              Chép key
            </button>
            <button type="button" className="button button-ghost button-sm" onClick={() => setNewKey(null)}>
              Đóng
            </button>
          </div>
        ) : null}

        <label>
          Tên key mới
          <input
            value={name}
            maxLength={100}
            placeholder="Ví dụ: Script đồng bộ Google Sheet"
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void handleCreate();
            }}
          />
        </label>
        <button
          type="button"
          className="button button-primary"
          disabled={creating}
          onClick={() => void handleCreate()}
        >
          <Icon name="plus" size={14} /> {creating ? "Đang tạo…" : "Tạo key"}
        </button>
      </div>

      {keys.length ? (
        <div className="members-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Tên</th>
                <th>Key</th>
                <th>Người tạo</th>
                <th>Dùng lần cuối</th>
                <th>Trạng thái</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {keys.map((key) => (
                <tr key={key.id}>
                  <td>{key.name}</td>
                  <td>
                    <code>{key.prefix}…</code>
                  </td>
                  <td>{key.createdBy?.name ?? "—"}</td>
                  <td>{formatTime(key.lastUsedAt)}</td>
                  <td>
                    <StatusBadge tone={key.revokedAt ? "gray" : "green"}>
                      {key.revokedAt ? "Đã thu hồi" : "Đang dùng"}
                    </StatusBadge>
                  </td>
                  <td>
                    {key.revokedAt ? null : (
                      <button
                        type="button"
                        className="button button-ghost button-sm"
                        onClick={() => void handleRevoke(key)}
                      >
                        Thu hồi
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="toolbar-hint">Chưa có API key nào.</p>
      )}
    </section>
  );
}
