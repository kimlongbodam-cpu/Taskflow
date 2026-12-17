"use client";

import { ResultCard } from "@/features/tasks/task-results-panel";
import { formatApiError } from "@/platform/api/format-api-error";
import {
  formatMetricValue,
  listProjectResults,
  RESULTS_CHANGED_EVENT,
} from "@/platform/api/task-results-api";
import type { ProjectResults, Task } from "@/platform/types";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/** Project-level roll-up of every result posted on the project's tasks. */
export function ProjectResultsSection({
  projectId,
  tasks,
  onOpenTask,
  onToast,
}: {
  projectId: string;
  tasks: Task[];
  onOpenTask?: (task: Task) => void;
  onToast: (msg: string) => void;
}) {
  const [data, setData] = useState<ProjectResults | null>(null);
  const [loading, setLoading] = useState(true);
  const [taskFilter, setTaskFilter] = useState("");
  const toastRef = useRef(onToast);
  toastRef.current = onToast;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await listProjectResults(projectId);
      setData(data);
    } catch (error) {
      toastRef.current(formatApiError(error, "Không tải được kết quả dự án"));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  // Reload when the task list changes (e.g. after the task modal saves).
  useEffect(() => {
    void load();
  }, [load, tasks]);

  useEffect(() => {
    const onChanged = () => void load();
    window.addEventListener(RESULTS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(RESULTS_CHANGED_EVENT, onChanged);
  }, [load]);

  const filtered = useMemo(
    () => (data?.results ?? []).filter((r) => !taskFilter || r.taskId === taskFilter),
    [data, taskFilter],
  );
  const tasksWithResults = useMemo(() => {
    const seen = new Map<string, string>();
    for (const r of data?.results ?? []) seen.set(r.task.id, r.task.title);
    return [...seen.entries()];
  }, [data]);

  return (
    <section className="panel project-results">
      <header className="section-header panel-header">
        <div className="section-title">
          <h2>Kết quả dự án</h2>
        </div>
        <div className="panel-header-actions">
          {tasksWithResults.length > 1 ? (
            <select
              className="project-results-filter"
              value={taskFilter}
              onChange={(e) => setTaskFilter(e.target.value)}
            >
              <option value="">Tất cả task</option>
              {tasksWithResults.map(([id, title]) => (
                <option key={id} value={id}>
                  {title}
                </option>
              ))}
            </select>
          ) : null}
          <button
            type="button"
            className="button button-secondary button-sm"
            onClick={() => void load()}
            disabled={loading}
          >
            {loading ? "Đang tải…" : "Tải lại"}
          </button>
        </div>
      </header>

      {data ? (
        <div className="project-results-body">
          <div className="project-results-summary">
            <span>
              <strong>{data.summary.results}</strong> lần cập nhật
            </span>
            <span>
              <strong>{data.summary.tasks}</strong> task có kết quả
            </span>
            <span>
              <strong>{data.summary.links}</strong> link
            </span>
            <span>
              <strong>{data.summary.files}</strong> file
            </span>
          </div>

          {data.totals.length ? (
            <div className="project-results-totals">
              {data.totals.map((t) => (
                <article key={`${t.name}|${t.unit}`}>
                  <small>{t.name}</small>
                  <strong>
                    {formatMetricValue(t.value)}
                    {t.unit ? <em> {t.unit}</em> : null}
                  </strong>
                  <span>tổng từ {t.count} lần cập nhật</span>
                </article>
              ))}
            </div>
          ) : null}

          {filtered.length === 0 ? (
            <p className="field-hint">
              Chưa có kết quả nào. Mở một task và bấm “Cập nhật kết quả” để thêm
              ghi chú, link, file và số liệu KPI — kết quả sẽ được tổng hợp ở đây.
            </p>
          ) : (
            <div className="result-list">
              {filtered.map((r) => {
                const task = tasks.find((t) => t.id === r.taskId);
                return (
                  <div key={r.id} className="project-result-item">
                    <ResultCard result={r} onToast={onToast} showTask />
                    {task && onOpenTask ? (
                      <button
                        type="button"
                        className="button button-ghost button-sm project-result-open"
                        onClick={() => onOpenTask(task)}
                      >
                        Mở task →
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : loading ? (
        <p className="field-hint project-results-body">Đang tải kết quả…</p>
      ) : null}
    </section>
  );
}
