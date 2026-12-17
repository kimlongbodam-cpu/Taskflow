"use client";

import { deleteAttachment } from "@/platform/api/task-extras-api";
import {
  createTaskResult,
  deleteTaskResult,
  downloadAttachmentFile,
  formatMetricValue,
  listTaskResults,
  notifyResultsChanged,
  updateTaskResult,
  uploadResultFile,
  type TaskResultInput,
} from "@/platform/api/task-results-api";
import { formatApiError } from "@/platform/api/format-api-error";
import type { TaskAttachment, TaskResult } from "@/platform/types";
import { Icon } from "@/shared/components/icon";
import { useCallback, useEffect, useRef, useState } from "react";

/** Common marketing KPIs offered as suggestions; any name can be typed. */
export const METRIC_SUGGESTIONS = [
  "Lượt tiếp cận",
  "Lượt xem",
  "Tương tác",
  "Bình luận",
  "Chia sẻ",
  "Người theo dõi mới",
  "Khách hàng tiềm năng",
  "Đơn hàng",
  "Doanh thu",
  "Chi phí",
];

type LinkRow = { label: string; url: string };
type MetricRow = { name: string; value: string; unit: string };

const emptyLink = (): LinkRow => ({ label: "", url: "" });
const emptyMetric = (): MetricRow => ({ name: "", value: "", unit: "" });

export function TaskResultsPanel({
  taskId,
  onToast,
}: {
  taskId: string;
  onToast: (msg: string) => void;
}) {
  const [results, setResults] = useState<TaskResult[]>([]);
  const [loading, setLoading] = useState(true);
  /** null = form closed, "new" = adding, otherwise the result being edited */
  const [editing, setEditing] = useState<"new" | TaskResult | null>(null);

  // Parents often pass an inline onToast; keep it out of the load deps so we don't refetch every render.
  const toastRef = useRef(onToast);
  toastRef.current = onToast;

  const load = useCallback(async () => {
    try {
      const { data } = await listTaskResults(taskId);
      setResults(data);
    } catch (error) {
      toastRef.current(formatApiError(error, "Không tải được kết quả"));
    } finally {
      setLoading(false);
    }
  }, [taskId]);

  useEffect(() => {
    setLoading(true);
    setEditing(null);
    void load();
  }, [load]);

  async function handleDelete(result: TaskResult) {
    if (!window.confirm("Xóa kết quả này cùng các file đính kèm?")) return;
    try {
      await deleteTaskResult(taskId, result.id);
      setResults((list) => list.filter((r) => r.id !== result.id));
      notifyResultsChanged();
      onToast("Đã xóa kết quả");
    } catch (error) {
      onToast(formatApiError(error, "Không xóa được kết quả"));
    }
  }

  return (
    <div className="field task-results">
      <div className="task-results-head">
        <span>Kết quả ({results.length})</span>
        {editing === null ? (
          <button
            type="button"
            className="button button-primary button-sm"
            onClick={() => setEditing("new")}
          >
            <Icon name="plus" size={13} /> Cập nhật kết quả
          </button>
        ) : null}
      </div>

      {editing !== null ? (
        <ResultForm
          taskId={taskId}
          initial={editing === "new" ? null : editing}
          onToast={onToast}
          onCancel={() => setEditing(null)}
          onSaved={(saved) => {
            setResults((list) =>
              list.some((r) => r.id === saved.id)
                ? list.map((r) => (r.id === saved.id ? saved : r))
                : [saved, ...list],
            );
            setEditing(null);
          }}
        />
      ) : null}

      {loading ? (
        <p className="field-hint">Đang tải kết quả…</p>
      ) : results.length === 0 && editing === null ? (
        <p className="field-hint">
          Chưa có kết quả. Bấm “Cập nhật kết quả” để ghi lại kết quả, link bài
          đăng, file báo cáo và số liệu KPI.
        </p>
      ) : (
        <div className="result-list">
          {results.map((r) => (
            <ResultCard
              key={r.id}
              result={r}
              onToast={onToast}
              onEdit={r.canEdit ? () => setEditing(r) : undefined}
              onDelete={r.canEdit ? () => void handleDelete(r) : undefined}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function ResultCard({
  result,
  onToast,
  onEdit,
  onDelete,
  showTask,
}: {
  result: TaskResult;
  onToast: (msg: string) => void;
  onEdit?: () => void;
  onDelete?: () => void;
  /** Show which task the result belongs to (project roll-up) */
  showTask?: boolean;
}) {
  return (
    <article className="result-card">
      <header>
        <div>
          {showTask ? (
            <strong className="result-task">{result.task.title}</strong>
          ) : null}
          <small>
            {result.author.name} ·{" "}
            {new Date(result.createdAt).toLocaleString("vi-VN", {
              day: "2-digit",
              month: "2-digit",
              year: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            })}
            {result.updatedAt !== result.createdAt ? " · đã sửa" : ""}
          </small>
        </div>
        {onEdit || onDelete ? (
          <div className="result-actions">
            {onEdit ? (
              <button
                type="button"
                className="button button-ghost button-sm"
                onClick={onEdit}
              >
                Sửa
              </button>
            ) : null}
            {onDelete ? (
              <button
                type="button"
                className="button button-ghost button-sm"
                onClick={onDelete}
              >
                Xóa
              </button>
            ) : null}
          </div>
        ) : null}
      </header>

      {result.metrics.length ? (
        <div className="result-metrics">
          {result.metrics.map((m, i) => (
            <span key={i} className="result-metric">
              <small>{m.name}</small>
              <strong>
                {formatMetricValue(m.value)}
                {m.unit ? <em> {m.unit}</em> : null}
              </strong>
            </span>
          ))}
        </div>
      ) : null}

      {result.note ? <p className="result-note">{result.note}</p> : null}

      {result.links.length ? (
        <ul className="result-links">
          {result.links.map((l, i) => (
            <li key={i}>
              🔗{" "}
              <a href={l.url} target="_blank" rel="noopener noreferrer">
                {l.label || shortUrl(l.url)}
              </a>
            </li>
          ))}
        </ul>
      ) : null}

      {result.attachments.length ? (
        <ul className="result-links">
          {result.attachments.map((a) => (
            <li key={a.id}>
              {a.url ? (
                <a href={a.url} target="_blank" rel="noopener noreferrer">
                  🔗 {a.fileName}
                </a>
              ) : (
                <button
                  type="button"
                  className="attachment-link"
                  onClick={() =>
                    void downloadAttachmentFile(a).catch(() =>
                      onToast("Không tải được file"),
                    )
                  }
                >
                  📎 {a.fileName}
                  <small> ({fileSize(a.sizeBytes)})</small>
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </article>
  );
}

function ResultForm({
  taskId,
  initial,
  onToast,
  onCancel,
  onSaved,
}: {
  taskId: string;
  initial: TaskResult | null;
  onToast: (msg: string) => void;
  onCancel: () => void;
  onSaved: (result: TaskResult) => void;
}) {
  const [note, setNote] = useState(initial?.note ?? "");
  const [links, setLinks] = useState<LinkRow[]>(
    initial?.links.length ? initial.links.map((l) => ({ ...l })) : [],
  );
  const [metrics, setMetrics] = useState<MetricRow[]>(
    initial?.metrics.length
      ? initial.metrics.map((m) => ({
          name: m.name,
          value: String(m.value),
          unit: m.unit,
        }))
      : [],
  );
  const [existingFiles, setExistingFiles] = useState<TaskAttachment[]>(
    initial?.attachments ?? [],
  );
  const [removedFileIds, setRemovedFileIds] = useState<string[]>([]);
  const [newFiles, setNewFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);

  function patchRow<T>(
    setter: (fn: (rows: T[]) => T[]) => void,
    index: number,
    patch: Partial<T>,
  ) {
    setter((rows) =>
      rows.map((r, i) => (i === index ? { ...r, ...patch } : r)),
    );
  }

  function buildInput(): TaskResultInput | string {
    const cleanLinks = [];
    for (const l of links) {
      const url = l.url.trim();
      if (!url && !l.label.trim()) continue;
      if (!url) return "Link đang thiếu địa chỉ URL";
      cleanLinks.push({
        label: l.label.trim(),
        url: /^https?:\/\//i.test(url) ? url : `https://${url}`,
      });
    }
    const cleanMetrics = [];
    for (const m of metrics) {
      if (!m.name.trim() && !m.value.trim()) continue;
      if (!m.name.trim()) return "Số liệu đang thiếu tên chỉ số";
      const value = parseNumber(m.value);
      if (value === null) return `“${m.name}” cần một con số hợp lệ`;
      cleanMetrics.push({ name: m.name.trim(), value, unit: m.unit.trim() });
    }
    const remainingFiles = existingFiles.length + newFiles.length;
    if (
      !note.trim() &&
      !cleanLinks.length &&
      !cleanMetrics.length &&
      remainingFiles === 0
    ) {
      return "Nhập ít nhất một nội dung: ghi chú, link, số liệu hoặc file";
    }
    return { note: note.trim(), links: cleanLinks, metrics: cleanMetrics };
  }

  async function handleSave() {
    const input = buildInput();
    if (typeof input === "string") {
      onToast(input);
      return;
    }
    setSaving(true);
    try {
      let saved = initial
        ? (await updateTaskResult(taskId, initial.id, input)).data
        : (await createTaskResult(taskId, input)).data;

      for (const id of removedFileIds) {
        await deleteAttachment(taskId, id);
      }
      const failed: string[] = [];
      const uploaded: TaskAttachment[] = [];
      for (const file of newFiles) {
        try {
          uploaded.push(await uploadResultFile(taskId, saved.id, file));
        } catch (error) {
          failed.push(error instanceof Error ? error.message : file.name);
        }
      }
      saved = {
        ...saved,
        attachments: [
          ...saved.attachments.filter((a) => !removedFileIds.includes(a.id)),
          ...uploaded,
        ],
      };
      onSaved(saved);
      notifyResultsChanged();
      onToast(
        failed.length
          ? `Đã lưu, nhưng lỗi file: ${failed.join("; ")}`
          : "Đã lưu kết quả",
      );
    } catch (error) {
      onToast(formatApiError(error, "Không lưu được kết quả"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="result-form">
      <label className="result-form-block">
        <small>Kết quả đạt được</small>
        <textarea
          value={note}
          rows={3}
          maxLength={5000}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Ví dụ: Đã đăng 3 bài Facebook, bài chính đạt 12k lượt tiếp cận…"
        />
      </label>

      <div className="result-form-block">
        <small>Số liệu KPI</small>
        {metrics.map((m, i) => (
          <div className="result-row result-row-metric" key={i}>
            <input
              list="result-metric-names"
              value={m.name}
              placeholder="Chỉ số (VD: Lượt xem)"
              onChange={(e) =>
                patchRow(setMetrics, i, { name: e.target.value })
              }
            />
            <input
              inputMode="decimal"
              value={m.value}
              placeholder="Giá trị"
              onChange={(e) =>
                patchRow(setMetrics, i, { value: e.target.value })
              }
            />
            <input
              value={m.unit}
              placeholder="Đơn vị"
              onChange={(e) =>
                patchRow(setMetrics, i, { unit: e.target.value })
              }
            />
            <button
              type="button"
              className="checklist-remove"
              aria-label="Bỏ số liệu"
              onClick={() =>
                setMetrics((rows) => rows.filter((_, j) => j !== i))
              }
            >
              ×
            </button>
          </div>
        ))}
        <datalist id="result-metric-names">
          {METRIC_SUGGESTIONS.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        <button
          type="button"
          className="button button-secondary button-sm"
          onClick={() => setMetrics((rows) => [...rows, emptyMetric()])}
        >
          <Icon name="plus" size={12} /> Thêm số liệu
        </button>
      </div>

      <div className="result-form-block">
        <small>Link (bài đăng, Google Drive, báo cáo…)</small>
        {links.map((l, i) => (
          <div className="result-row result-row-link" key={i}>
            <input
              value={l.label}
              placeholder="Tên link (không bắt buộc)"
              onChange={(e) => patchRow(setLinks, i, { label: e.target.value })}
            />
            <input
              value={l.url}
              placeholder="https://…"
              onChange={(e) => patchRow(setLinks, i, { url: e.target.value })}
            />
            <button
              type="button"
              className="checklist-remove"
              aria-label="Bỏ link"
              onClick={() => setLinks((rows) => rows.filter((_, j) => j !== i))}
            >
              ×
            </button>
          </div>
        ))}
        <button
          type="button"
          className="button button-secondary button-sm"
          onClick={() => setLinks((rows) => [...rows, emptyLink()])}
        >
          <Icon name="plus" size={12} /> Thêm link
        </button>
      </div>

      <div className="result-form-block">
        <small>File / ảnh (tối đa 8MB mỗi file)</small>
        {existingFiles.length || newFiles.length ? (
          <ul className="attachment-list">
            {existingFiles.map((a) => (
              <li key={a.id}>
                <span>📎 {a.fileName}</span>
                <button
                  type="button"
                  className="checklist-remove"
                  aria-label="Bỏ file"
                  onClick={() => {
                    setExistingFiles((list) =>
                      list.filter((x) => x.id !== a.id),
                    );
                    setRemovedFileIds((ids) => [...ids, a.id]);
                  }}
                >
                  ×
                </button>
              </li>
            ))}
            {newFiles.map((f, i) => (
              <li key={`new-${i}`}>
                <span>
                  📎 {f.name} <small>({fileSize(f.size)} · chưa tải lên)</small>
                </span>
                <button
                  type="button"
                  className="checklist-remove"
                  aria-label="Bỏ file"
                  onClick={() =>
                    setNewFiles((list) => list.filter((_, j) => j !== i))
                  }
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <label className="button button-secondary button-sm file-upload-btn">
          <Icon name="plus" size={12} /> Chọn file…
          <input
            type="file"
            hidden
            multiple
            onChange={(e) => {
              const picked = Array.from(e.target.files ?? []);
              const tooBig = picked.filter((f) => f.size > 8 * 1024 * 1024);
              if (tooBig.length)
                onToast(
                  `File quá 8MB: ${tooBig.map((f) => f.name).join(", ")}`,
                );
              setNewFiles((list) => [
                ...list,
                ...picked.filter((f) => f.size <= 8 * 1024 * 1024),
              ]);
              e.target.value = "";
            }}
          />
        </label>
      </div>

      <div className="result-form-actions">
        <button
          type="button"
          className="button button-secondary button-sm"
          onClick={onCancel}
          disabled={saving}
        >
          Hủy
        </button>
        <button
          type="button"
          className="button button-primary button-sm"
          onClick={() => void handleSave()}
          disabled={saving}
        >
          {saving ? "Đang lưu…" : initial ? "Lưu thay đổi" : "Lưu kết quả"}
        </button>
      </div>
    </div>
  );
}

/** Accepts "1200", "1.200" (vi thousands), "1,200", "1,5" and "1.5". */
function parseNumber(raw: string): number | null {
  let s = raw.trim().replace(/\s/g, "");
  if (!s) return null;
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s))
    s = s.replace(/\./g, "").replace(",", ".");
  else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, "");
  else s = s.replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function fileSize(bytes: number) {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function shortUrl(url: string) {
  try {
    const u = new URL(url);
    const path =
      u.pathname.length > 24 ? `${u.pathname.slice(0, 24)}…` : u.pathname;
    return `${u.hostname}${path === "/" ? "" : path}`;
  } catch {
    return url;
  }
}
