"use client";

import {
  decideReportDraft,
  fetchLatestReportDraft,
  fetchReportSummary,
  generateReportDraft,
  type DepartmentProgressRow,
  type ProjectReportRow,
  type ReportDraft,
  type ReportSummary,
} from "@/platform/api/reports-api";
import { formatApiError, logApiError } from "@/platform/api/format-api-error";
import { Icon } from "@/shared/components/icon";
import { PageHeading, StatusBadge } from "@/shared/components/ui";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

type ReportTab = "overview" | "projects";

export function ReportsScreen({
  onToast,
}: {
  onToast: (message: string) => void;
}) {
  const [summary, setSummary] = useState<ReportSummary | null>(null);
  const [draft, setDraft] = useState<ReportDraft | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<ReportTab>("overview");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [sumRes, draftRes] = await Promise.all([
        fetchReportSummary(),
        fetchLatestReportDraft(),
      ]);
      setSummary(sumRes.data);
      setDraft(draftRes.data);
    } catch (error) {
      logApiError(error, "reports.load");
      onToast(formatApiError(error, "Không tải được báo cáo"));
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const projectRows = useMemo(
    () => summary?.projectReports ?? [],
    [summary],
  );

  async function handleGenerate() {
    setBusy(true);
    try {
      const { data } = await generateReportDraft();
      setDraft(data.draft);
      setSummary(data.summary);
      onToast(
        `AI đã soạn báo cáo từ ${data.summary.kpis.totalTasks} task và ${data.summary.kpis.projectCount} dự án`,
      );
    } catch (error) {
      logApiError(error, "reports.generate");
      onToast(formatApiError(error, "Không soạn được báo cáo"));
    } finally {
      setBusy(false);
    }
  }

  async function handleDecide(decision: "approved" | "rejected") {
    if (!draft?.id) return;
    setBusy(true);
    try {
      const { data } = await decideReportDraft(draft.id, decision);
      setDraft((current) =>
        current ? { ...current, status: data.status } : current,
      );
      onToast(
        decision === "approved"
          ? "Đã duyệt báo cáo (ghi audit)"
          : "Đã từ chối báo cáo nháp",
      );
    } catch (error) {
      logApiError(error, "reports.decide");
      onToast(formatApiError(error, "Không cập nhật được trạng thái"));
    } finally {
      setBusy(false);
    }
  }

  function handleExport() {
    if (!summary) {
      onToast("Chưa có dữ liệu để xuất");
      return;
    }
    const payload = {
      exportedAt: new Date().toISOString(),
      summary,
      draft,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `teamflow-report-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onToast("Đã xuất file JSON báo cáo");
  }

  const draftStatus = draft?.status ?? "pending";

  return (
    <div className="screen-stack">
      <PageHeading
        title="Báo cáo"
        subtitle={
          summary?.period.label ??
          (loading ? "Đang tải…" : "Chưa có dữ liệu")
        }
      >
        <button
          type="button"
          className="button button-ai"
          disabled={busy}
          onClick={() => void handleGenerate()}
        >
          <Icon name="sparkles" size={16} />{" "}
          {busy ? "Đang soạn…" : "AI soạn báo cáo"}
        </button>
        <button
          type="button"
          className="button button-secondary"
          onClick={handleExport}
        >
          Xuất dữ liệu
        </button>
      </PageHeading>

      {/* Dashboard vs Reports — rõ ràng */}
      <section className="report-scope-banner">
        <div className="report-scope-card">
          <header>
            <Icon name="dashboard" size={16} />
            <strong>Tổng quan (Dashboard)</strong>
            <Link href="/dashboard" className="report-scope-link">
              Mở →
            </Link>
          </header>
          <p>
            {summary?.scopeNote?.dashboard ??
              "Việc hôm nay, sắp hạn 7 ngày, quá hạn — theo dõi hành động trong ngày."}
          </p>
        </div>
        <div className="report-scope-card active">
          <header>
            <Icon name="reports" size={16} />
            <strong>Báo cáo (trang này)</strong>
          </header>
          <p>
            {summary?.scopeNote?.reports ??
              "Tỷ lệ đúng hạn, workload, tiến độ từng dự án/milestone, nháp AI có duyệt."}
          </p>
        </div>
      </section>

      <div className="report-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "overview"}
          className={`report-tab${tab === "overview" ? " active" : ""}`}
          onClick={() => setTab("overview")}
        >
          Tổng hợp tổ chức
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "projects"}
          className={`report-tab${tab === "projects" ? " active" : ""}`}
          onClick={() => setTab("projects")}
        >
          Báo cáo dự án
          {summary ? (
            <span className="report-tab-count">
              {summary.kpis.projectCount}
            </span>
          ) : null}
        </button>
      </div>

      {tab === "overview" ? (
        <>
          {summary ? (
            <div className="kpi-strip report-kpi-strip">
              <Kpi label="Task" value={String(summary.kpis.totalTasks)} />
              <Kpi label="Hoàn thành" value={String(summary.kpis.doneTasks)} />
              <Kpi label="Quá hạn" value={String(summary.kpis.overdue)} />
              <Kpi label="Đúng hạn" value={`${summary.kpis.onTimeRate}%`} />
              <Kpi
                label="Dự án risk"
                value={String(summary.kpis.riskProjects)}
              />
            </div>
          ) : null}

          <section className="report-draft-panel">
            <header className="section-header">
              <div className="section-title ai-title">
                <Icon name="sparkles" size={18} />
                <h2>{draft?.title ?? "Báo cáo tuần · bản nháp AI"}</h2>
              </div>
              {draft ? (
                <StatusBadge
                  tone={
                    draftStatus === "pending"
                      ? "amber"
                      : draftStatus === "approved"
                        ? "green"
                        : "red"
                  }
                >
                  {draftStatus === "pending"
                    ? "Chờ duyệt"
                    : draftStatus === "approved"
                      ? "Đã duyệt"
                      : "Đã từ chối"}
                </StatusBadge>
              ) : (
                <StatusBadge tone="gray">Chưa có nháp</StatusBadge>
              )}
            </header>
            <div className="report-copy">
              <span className="insight-icon">
                <Icon name="reports" size={18} />
              </span>
              <div>
                {draft?.summary ? (
                  <p>
                    <strong>Tóm tắt:</strong> {draft.summary}
                  </p>
                ) : (
                  <p className="field-hint">
                    Bấm <strong>AI soạn báo cáo</strong> để tạo nháp từ task và
                    dự án thật (có đoạn báo cáo dự án + audit log).
                  </p>
                )}
                <div className="source-chips">
                  <span>{summary?.kpis.totalTasks ?? 0} task</span>
                  <span>{summary?.kpis.projectCount ?? 0} dự án</span>
                  <span>
                    {draft?.sources?.generatedAt
                      ? new Date(draft.sources.generatedAt).toLocaleString(
                          "vi-VN",
                        )
                      : "Chưa generate"}
                  </span>
                  <span>{draft?.sources?.model ?? "—"}</span>
                </div>
                {draft && draftStatus === "pending" ? (
                  <div className="inline-actions">
                    <button
                      type="button"
                      className="button button-ai button-sm"
                      disabled={busy}
                      onClick={() => void handleDecide("approved")}
                    >
                      <Icon name="check" size={14} /> Duyệt
                    </button>
                    <button
                      type="button"
                      className="button button-ghost button-sm"
                      disabled={busy}
                      onClick={() => void handleDecide("rejected")}
                    >
                      Từ chối
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          </section>

          <div className="report-grid">
            <ReportBars
              title="Tỷ lệ / tiến độ theo phòng ban"
              items={(summary?.byDepartment ?? []).map((d) => [
                d.name,
                d.value,
                d.color,
              ])}
              suffix="%"
              emptyHint="Chưa có task theo phòng ban"
            />
            <ReportBars
              title="Workload (task đang mở)"
              items={(summary?.byAssignee ?? []).map((a) => [
                a.name,
                a.value,
                a.color,
              ])}
              suffix=""
              openCounts={summary?.byAssignee.map((a) => a.open)}
              emptyHint="Chưa có assignee"
            />
          </div>

          {/* Mini project strip on overview */}
          {projectRows.length > 0 ? (
            <section className="panel">
              <header className="section-header panel-header">
                <div className="section-title">
                  <h2>Dự án (tóm tắt)</h2>
                </div>
                <button
                  type="button"
                  className="button button-ghost button-sm"
                  onClick={() => setTab("projects")}
                >
                  Xem báo cáo dự án đầy đủ →
                </button>
              </header>
              <div className="project-report-mini-grid">
                {projectRows.slice(0, 4).map((p) => (
                  <ProjectMiniCard key={p.id} project={p} />
                ))}
              </div>
            </section>
          ) : null}

          {summary && summary.riskTasks.length > 0 ? (
            <section className="panel">
              <header className="section-header panel-header">
                <div className="section-title">
                  <h2>Task rủi ro / sắp hạn</h2>
                </div>
              </header>
              <ul className="risk-task-list">
                {summary.riskTasks.map((t) => (
                  <li key={t.id}>
                    <strong>
                      {t.overdue ? "⚠ " : ""}
                      {t.title}
                    </strong>
                    <small>
                      {t.project ?? "—"} ·{" "}
                      {t.assignees.join(", ") || "Chưa gán"}
                      {t.dueAt
                        ? ` · ${new Date(t.dueAt).toLocaleString("vi-VN")}`
                        : ""}
                    </small>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      ) : (
        <ProjectsReportTab
          projects={projectRows}
          progressByDepartment={summary?.progressByDepartment ?? []}
          unassignedOpen={summary?.kpis.unassignedOpenTasks ?? 0}
          loading={loading}
          kpis={summary?.kpis}
        />
      )}
    </div>
  );
}

function ProjectsReportTab({
  projects,
  progressByDepartment,
  unassignedOpen,
  loading,
  kpis,
}: {
  projects: ProjectReportRow[];
  progressByDepartment: DepartmentProgressRow[];
  unassignedOpen: number;
  loading: boolean;
  kpis?: ReportSummary["kpis"];
}) {
  const projectsByDept = useMemo(() => {
    const map = new Map<string, ProjectReportRow[]>();
    for (const p of projects) {
      const key = p.department ?? "Chưa gán phòng ban";
      const list = map.get(key) ?? [];
      list.push(p);
      map.set(key, list);
    }
    return Array.from(map.entries()).sort((a, b) =>
      a[0].localeCompare(b[0], "vi"),
    );
  }, [projects]);

  return (
    <div className="screen-stack" style={{ gap: 14 }}>
      <div className="kpi-strip report-kpi-strip report-kpi-strip-4">
        <Kpi label="Dự án" value={String(kpis?.projectCount ?? projects.length)} />
        <Kpi label="Active" value={String(kpis?.activeProjects ?? "—")} />
        <Kpi label="Risk / trễ" value={String(kpis?.riskProjects ?? "—")} />
        <Kpi
          label="Task ngoài dự án"
          value={String(unassignedOpen)}
        />
      </div>

      {/* Tiến độ theo phòng ban */}
      <section className="panel">
        <header className="section-header panel-header">
          <div className="section-title">
            <h2>Tiến độ theo phòng ban</h2>
          </div>
          <StatusBadge tone="ai">
            Gộp từ dự án thuộc từng phòng · % = task done/total
          </StatusBadge>
        </header>
        {loading ? (
          <p className="field-hint" style={{ padding: 12 }}>
            Đang tải…
          </p>
        ) : progressByDepartment.length === 0 ? (
          <p className="field-hint" style={{ padding: 12 }}>
            Chưa có dự án gán phòng ban. Gán phòng ban cho dự án để xem tiến độ.
          </p>
        ) : (
          <div className="dept-progress-list">
            {progressByDepartment.map((d) => (
              <article className="dept-progress-row" key={d.id}>
                <div className="dept-progress-head">
                  <span>
                    <strong>{d.name}</strong>
                    <small>
                      {d.projectCount} dự án
                      {d.activeProjects
                        ? ` · ${d.activeProjects} active`
                        : ""}
                      {d.riskProjects > 0
                        ? ` · ${d.riskProjects} risk/trễ`
                        : ""}
                    </small>
                  </span>
                  <strong className="dept-progress-pct">{d.progress}%</strong>
                </div>
                <div className="project-progress-bar large">
                  <i
                    style={{
                      width: `${Math.min(100, Math.max(3, d.progress))}%`,
                      backgroundColor: d.color,
                    }}
                  />
                </div>
                <dl className="dept-progress-stats">
                  <div>
                    <dt>Task</dt>
                    <dd>
                      {d.tasks.done}/{d.tasks.total}
                    </dd>
                  </div>
                  <div>
                    <dt>Mở</dt>
                    <dd>{d.tasks.open}</dd>
                  </div>
                  <div>
                    <dt>Quá hạn</dt>
                    <dd
                      className={
                        d.tasks.overdue > 0 ? "text-danger" : undefined
                      }
                    >
                      {d.tasks.overdue}
                    </dd>
                  </div>
                  <div>
                    <dt>Milestone</dt>
                    <dd>
                      {d.milestones.done}/{d.milestones.total}
                    </dd>
                  </div>
                  <div>
                    <dt>TB dự án</dt>
                    <dd>{d.avgProjectProgress}%</dd>
                  </div>
                </dl>
                {d.projects.length > 0 ? (
                  <p className="dept-progress-projects">
                    Dự án: {d.projects.join(" · ")}
                  </p>
                ) : null}
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Nhóm dự án theo phòng ban */}
      {!loading && projectsByDept.length > 0 ? (
        <section className="panel">
          <header className="section-header panel-header">
            <div className="section-title">
              <h2>Dự án theo phòng ban</h2>
            </div>
          </header>
          <div className="dept-project-groups">
            {projectsByDept.map(([deptName, list]) => {
              const deptMeta = progressByDepartment.find(
                (d) => d.name === deptName,
              );
              return (
                <div className="dept-project-group" key={deptName}>
                  <header className="dept-project-group-head">
                    <strong>{deptName}</strong>
                    <StatusBadge tone="gray">
                      {list.length} dự án
                      {deptMeta ? ` · ${deptMeta.progress}%` : ""}
                    </StatusBadge>
                  </header>
                  <div className="dept-project-group-body">
                    {list.map((p) => (
                      <Link
                        key={p.id}
                        href={`/projects/${p.id}`}
                        className="dept-project-chip"
                      >
                        <span>
                          <strong>{p.name}</strong>
                          <small>
                            {p.tasks.done}/{p.tasks.total} task
                            {p.tasks.overdue > 0
                              ? ` · ${p.tasks.overdue} quá hạn`
                              : ""}
                          </small>
                        </span>
                        <span className="dept-project-chip-pct">
                          {p.progress}%
                        </span>
                      </Link>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      <section className="panel">
        <header className="section-header panel-header">
          <div className="section-title">
            <h2>Bảng chi tiết theo dự án</h2>
          </div>
          <StatusBadge tone="gray">
            Tiến độ = done/total task · khác KPI “hôm nay” trên Dashboard
          </StatusBadge>
        </header>

        {loading ? (
          <p className="field-hint" style={{ padding: 12 }}>
            Đang tải…
          </p>
        ) : projects.length === 0 ? (
          <p className="field-hint" style={{ padding: 12 }}>
            Chưa có dự án. Tạo dự án và gắn task để xem báo cáo.
          </p>
        ) : (
          <div className="project-report-table-wrap">
            <table className="data-table project-report-table">
              <thead>
                <tr>
                  <th>Dự án</th>
                  <th>Health</th>
                  <th>Tiến độ</th>
                  <th>Task</th>
                  <th>Quá hạn</th>
                  <th>Đúng hạn</th>
                  <th>Milestone</th>
                  <th>Owner / PB</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {projects.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <strong>{p.name}</strong>
                      <small className="project-report-sub">
                        {p.status}
                        {p.dueAt
                          ? ` · hạn ${new Date(p.dueAt).toLocaleDateString("vi-VN")}`
                          : ""}
                      </small>
                    </td>
                    <td>
                      <HealthBadge health={p.health} />
                    </td>
                    <td>
                      <div className="project-progress-cell">
                        <div className="project-progress-bar">
                          <i
                            style={{
                              width: `${Math.min(100, p.progress)}%`,
                              backgroundColor: p.color,
                            }}
                          />
                        </div>
                        <strong>{p.progress}%</strong>
                      </div>
                    </td>
                    <td>
                      {p.tasks.done}/{p.tasks.total}
                      <small className="project-report-sub">
                        {p.tasks.open} mở
                      </small>
                    </td>
                    <td>
                      <span
                        className={
                          p.tasks.overdue > 0 ? "text-danger" : undefined
                        }
                      >
                        {p.tasks.overdue}
                      </span>
                    </td>
                    <td>{p.tasks.onTimeRate}%</td>
                    <td>
                      {p.milestones.done}/{p.milestones.total}
                      {p.milestones.next ? (
                        <small className="project-report-sub">
                          Tiếp: {p.milestones.next.title}
                        </small>
                      ) : null}
                      {p.milestones.overdue > 0 ? (
                        <small className="project-report-sub text-danger">
                          {p.milestones.overdue} MS quá hạn
                        </small>
                      ) : null}
                    </td>
                    <td>
                      <small>
                        {p.owner ?? "—"}
                        <br />
                        {p.department ?? "Chưa gán PB"}
                      </small>
                    </td>
                    <td>
                      <Link
                        href={`/projects/${p.id}`}
                        className="button button-ghost button-sm"
                      >
                        Chi tiết
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="project-report-cards">
        {projects.map((p) => (
          <article className="project-report-card" key={`card-${p.id}`}>
            <header>
              <span>
                <strong>{p.name}</strong>
                <small>
                  {p.department ?? "—"} · {p.owner ?? "Chưa owner"}
                </small>
              </span>
              <HealthBadge health={p.health} />
            </header>
            <div className="project-progress-bar large">
              <i
                style={{
                  width: `${Math.min(100, p.progress)}%`,
                  backgroundColor: p.color,
                }}
              />
            </div>
            <dl className="project-report-stats">
              <div>
                <dt>Tiến độ</dt>
                <dd>{p.progress}%</dd>
              </div>
              <div>
                <dt>Task</dt>
                <dd>
                  {p.tasks.done}/{p.tasks.total}
                </dd>
              </div>
              <div>
                <dt>Quá hạn</dt>
                <dd className={p.tasks.overdue ? "text-danger" : undefined}>
                  {p.tasks.overdue}
                </dd>
              </div>
              <div>
                <dt>Milestone</dt>
                <dd>
                  {p.milestones.done}/{p.milestones.total}
                </dd>
              </div>
            </dl>
            {p.milestones.next ? (
              <p className="project-report-next-ms">
                Milestone tiếp: <strong>{p.milestones.next.title}</strong>
                {" · "}
                {new Date(p.milestones.next.dueAt).toLocaleDateString("vi-VN")}
              </p>
            ) : null}
            <footer>
              <Link
                href={`/projects/${p.id}`}
                className="button button-secondary button-sm"
              >
                Mở dự án
              </Link>
            </footer>
          </article>
        ))}
      </div>
    </div>
  );
}

function ProjectMiniCard({ project: p }: { project: ProjectReportRow }) {
  return (
    <Link href={`/projects/${p.id}`} className="project-report-mini">
      <span className="project-report-mini-head">
        <strong>{p.name}</strong>
        <HealthBadge health={p.health} />
      </span>
      <div className="project-progress-bar">
        <i
          style={{
            width: `${Math.min(100, p.progress)}%`,
            backgroundColor: p.color,
          }}
        />
      </div>
      <small>
        {p.progress}% · {p.tasks.done}/{p.tasks.total} task
        {p.tasks.overdue > 0 ? ` · ${p.tasks.overdue} quá hạn` : ""}
      </small>
    </Link>
  );
}

function HealthBadge({ health }: { health: string }) {
  const map: Record<
    string,
    { label: string; tone: "green" | "amber" | "red" | "gray" }
  > = {
    ON_TRACK: { label: "Đúng tiến độ", tone: "green" },
    RISK: { label: "Rủi ro", tone: "amber" },
    LATE: { label: "Trễ", tone: "red" },
  };
  const item = map[health] ?? { label: health, tone: "gray" as const };
  return <StatusBadge tone={item.tone}>{item.label}</StatusBadge>;
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <div className="report-kpi">
      <small>{label}</small>
      <strong>{value}</strong>
    </div>
  );
}

function ReportBars({
  title,
  items,
  suffix,
  openCounts,
  emptyHint,
}: {
  title: string;
  items: [string, number, string][];
  suffix: string;
  openCounts?: number[];
  emptyHint?: string;
}) {
  return (
    <section className="panel report-bars">
      <header className="section-header panel-header">
        <div className="section-title">
          <h2>{title}</h2>
        </div>
      </header>
      <div>
        {items.length === 0 ? (
          <p className="field-hint" style={{ padding: 12 }}>
            {emptyHint ?? "Không có dữ liệu"}
          </p>
        ) : (
          items.map(([name, value, color], index) => (
            <div className="report-bar-row" key={name}>
              <span>{name}</span>
              <div>
                <i
                  style={{
                    width: `${Math.min(100, Math.max(4, value))}%`,
                    backgroundColor: color,
                  }}
                />
              </div>
              <strong>
                {suffix
                  ? `${value}${suffix}`
                  : `${openCounts?.[index] ?? value} task`}
              </strong>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
