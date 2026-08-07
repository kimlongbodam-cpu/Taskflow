"use client";

import type { Priority, Project, Task } from "@/platform/types";
import { Icon } from "@/shared/components/icon";
import {
  Avatar,
  PageHeading,
  PriorityBadge,
  StatusBadge,
} from "@/shared/components/ui";
import { useMemo } from "react";

interface DashboardScreenProps {
  userName?: string;
  tasks: Task[];
  projects: Project[];
  loading?: boolean;
  onCreateTask: () => void;
  onNavigate: (view: "calendar" | "ai" | "tasks" | "reports" | "projects") => void;
  onToast: (message: string) => void;
}

function startOfDay(date: Date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function endOfDay(date: Date) {
  const d = new Date(date);
  d.setHours(23, 59, 59, 999);
  return d;
}

export function DashboardScreen({
  userName = "bạn",
  tasks,
  projects,
  loading,
  onCreateTask,
  onNavigate,
  onToast,
}: DashboardScreenProps) {
  const now = useMemo(() => new Date(), []);
  const todayStart = startOfDay(now);
  const todayEnd = endOfDay(now);
  const weekEnd = endOfDay(new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000));

  const openTasks = useMemo(
    () => tasks.filter((task) => task.status !== "done"),
    [tasks],
  );

  const summary = useMemo(() => {
    let today = 0;
    let todayDone = 0;
    let upcoming = 0;
    let overdue = 0;
    let nearest: Date | null = null;

    for (const task of tasks) {
      if (!task.dueAt) continue;
      const due = new Date(task.dueAt);
      if (Number.isNaN(due.getTime())) continue;

      const isDone = task.status === "done";
      if (due >= todayStart && due <= todayEnd) {
        today += 1;
        if (isDone) todayDone += 1;
      }
      if (!isDone && due > todayEnd && due <= weekEnd) {
        upcoming += 1;
      }
      if (!isDone && due < todayStart) {
        overdue += 1;
      }
      if (!isDone && due >= todayStart) {
        if (!nearest || due < nearest) nearest = due;
      }
    }

    const riskProjects = projects.filter((p) => p.health === "risk").length;
    const watching = openTasks.length;

    return {
      today,
      todayDone,
      upcoming,
      overdue,
      watching,
      riskProjects,
      nearest,
    };
  }, [tasks, projects, openTasks, todayStart, todayEnd, weekEnd]);

  const deadlines = useMemo(() => {
    return openTasks
      .filter((task) => task.dueAt)
      .map((task) => ({
        task,
        due: new Date(task.dueAt),
      }))
      .filter((item) => !Number.isNaN(item.due.getTime()))
      .filter((item) => item.due <= weekEnd)
      .sort((a, b) => a.due.getTime() - b.due.getTime())
      .slice(0, 8)
      .map(({ task, due }) => {
        const isOverdue = due < todayStart;
        const isToday = due >= todayStart && due <= todayEnd;
        return {
          id: task.id,
          day: due.toLocaleDateString("vi-VN", { day: "2-digit" }),
          month: `TH${due.getMonth() + 1}`,
          title: task.title,
          meta: [
            task.project,
            task.assignees.map((a) => a.name).join(", "),
          ]
            .filter(Boolean)
            .join(" · "),
          priority: task.priority as Priority,
          dueLabel: isOverdue
            ? "Quá hạn"
            : isToday
              ? due.toLocaleTimeString("vi-VN", {
                  hour: "2-digit",
                  minute: "2-digit",
                })
              : due.toLocaleDateString("vi-VN", {
                  weekday: "short",
                  day: "2-digit",
                  month: "2-digit",
                }),
          tone: (isOverdue ? "red" : isToday ? "amber" : "gray") as
            | "red"
            | "amber"
            | "gray",
        };
      });
  }, [openTasks, todayStart, todayEnd, weekEnd]);

  const recentTasks = useMemo(() => {
    return [...tasks]
      .sort((a, b) => (a.dueAt < b.dueAt ? 1 : -1))
      .slice(0, 5);
  }, [tasks]);

  const weekday = now.toLocaleDateString("vi-VN", { weekday: "long" });
  const dateLabel = now.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

  const kpis = [
    {
      label: "Việc hôm nay",
      value: String(summary.today),
      note:
        summary.today === 0
          ? "Không có deadline hôm nay"
          : `${summary.todayDone} đã xong trong ngày`,
      icon: "tasks" as const,
      tone: "blue",
    },
    {
      label: "Sắp đến hạn",
      value: String(summary.upcoming),
      note: summary.nearest
        ? `Gần nhất: ${summary.nearest.toLocaleString("vi-VN", {
            day: "2-digit",
            month: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
          })}`
        : "Không có trong 7 ngày",
      icon: "clock" as const,
      tone: "amber",
    },
    {
      label: "Quá hạn",
      value: String(summary.overdue),
      note:
        summary.overdue === 0
          ? "Không có task trễ"
          : "Cần xử lý hoặc gia hạn",
      icon: "warning" as const,
      tone: "red",
    },
    {
      label: "Đang mở",
      value: String(summary.watching),
      note:
        summary.riskProjects > 0
          ? `${summary.riskProjects} dự án rủi ro`
          : `${projects.length} dự án`,
      icon: "sparkles" as const,
      tone: "ai",
    },
  ];

  return (
    <div className="screen-stack">
      <PageHeading
        title={`Chào ${userName}, hôm nay là ${weekday}`}
        subtitle={`${dateLabel} · ${openTasks.length} việc đang mở · ${summary.overdue} quá hạn`}
      >
        <button
          type="button"
          className="button button-secondary"
          onClick={() => onNavigate("projects")}
        >
          Dự án
        </button>
        <button
          type="button"
          className="button button-primary"
          onClick={() => onCreateTask()}
        >
          <Icon name="plus" size={16} /> Tạo task
        </button>
      </PageHeading>

      {loading ? <p className="toolbar-hint">Đang tải dữ liệu…</p> : null}

      <section className="kpi-grid" aria-label="Chỉ số tổng quan">
        {kpis.map((kpi) => (
          <article className="kpi-card" key={kpi.label}>
            <span className={`kpi-icon kpi-${kpi.tone}`}>
              <Icon name={kpi.icon} size={18} />
            </span>
            <span className="kpi-label">{kpi.label}</span>
            <strong>{kpi.value}</strong>
            <small>{kpi.note}</small>
          </article>
        ))}
      </section>

      <section className="insight-panel">
        <header className="section-header">
          <div className="section-title ai-title">
            <Icon name="sparkles" size={18} />
            <h2>Theo dõi nhanh</h2>
          </div>
          <StatusBadge tone="ai">Từ task & dự án thật</StatusBadge>
        </header>
        <div className="insight-row">
          <span className="insight-icon">
            <Icon name="warning" size={18} />
          </span>
          <div className="insight-content">
            <p>
              {summary.overdue > 0 ? (
                <>
                  Có <strong>{summary.overdue} task quá hạn</strong>. Ưu tiên
                  xử lý hoặc cập nhật deadline.
                </>
              ) : (
                <>
                  Không có task quá hạn. Tiếp tục theo dõi{" "}
                  <strong>{summary.upcoming}</strong> task sắp đến hạn trong 7
                  ngày.
                </>
              )}
            </p>
            <div className="inline-actions">
              <button
                type="button"
                className="button button-ai button-sm"
                onClick={() => onNavigate("tasks")}
              >
                Mở Kanban
              </button>
              <button
                type="button"
                className="button button-ghost button-sm"
                onClick={() => onNavigate("projects")}
              >
                Xem dự án
              </button>
            </div>
          </div>
        </div>
        <div className="insight-row">
          <span className="insight-icon">
            <Icon name="projects" size={18} />
          </span>
          <div className="insight-content">
            <p>
              Đang có <strong>{projects.length} dự án</strong>
              {summary.riskProjects > 0
                ? `, trong đó ${summary.riskProjects} dự án ở trạng thái rủi ro.`
                : ". Tất cả project đang ổn định."}
            </p>
            <div className="inline-actions">
              <button
                type="button"
                className="button button-ghost button-sm"
                onClick={() => onToast("Reminder AI sẽ nối module tuần 5")}
              >
                Xem nhắc việc (sắp có)
              </button>
            </div>
          </div>
        </div>
      </section>

      <div className="dashboard-grid">
        <section className="panel">
          <header className="section-header panel-header">
            <div className="section-title">
              <h2>Deadline 7 ngày tới</h2>
            </div>
            <button
              type="button"
              className="text-button"
              onClick={() => onNavigate("tasks")}
            >
              Xem task <Icon name="arrow" size={14} />
            </button>
          </header>
          <div className="deadline-list">
            {deadlines.length === 0 ? (
              <p className="field-hint">
                Không có task sắp đến hạn trong 7 ngày.
              </p>
            ) : (
              deadlines.map((item) => (
                <article className="deadline-row" key={item.id}>
                  <span className="date-tile">
                    <strong>{item.day}</strong>
                    <small>{item.month}</small>
                  </span>
                  <span className="deadline-copy">
                    <strong>{item.title}</strong>
                    <small>{item.meta || "Chưa gán"}</small>
                  </span>
                  <PriorityBadge priority={item.priority} />
                  <StatusBadge tone={item.tone}>{item.dueLabel}</StatusBadge>
                </article>
              ))
            )}
          </div>
        </section>

        <section className="panel">
          <header className="section-header panel-header">
            <div className="section-title">
              <h2>Task gần đây</h2>
            </div>
          </header>
          <div className="activity-list">
            {recentTasks.length === 0 ? (
              <p className="field-hint">Chưa có task. Tạo task đầu tiên.</p>
            ) : (
              recentTasks.map((task) => (
                <article key={task.id}>
                  {task.assignees[0] ? (
                    <Avatar person={task.assignees[0]} size="sm" />
                  ) : (
                    <span className="activity-ai">
                      <Icon name="tasks" size={15} />
                    </span>
                  )}
                  <p>
                    <strong>{task.title}</strong>
                    <br />
                    <small>
                      {statusLabel(task.status)}
                      {task.project ? ` · ${task.project}` : ""}
                      {task.dueLabel ? ` · ${task.dueLabel}` : ""}
                      {(task.commentCount ?? 0) > 0
                        ? ` · 💬 ${task.commentCount}`
                        : ""}
                      {task.mentionedMe ? " · @bạn" : ""}
                      {(task.labels?.length ?? 0) > 0
                        ? ` · ${task.labels!.map((l) => l.name).join(", ")}`
                        : ""}
                    </small>
                  </p>
                  <time>
                    <PriorityBadge priority={task.priority} />
                  </time>
                </article>
              ))
            )}
          </div>
          <button
            type="button"
            className="panel-footer-action"
            onClick={() => onNavigate("tasks")}
          >
            Mở bảng công việc
          </button>
        </section>
      </div>
    </div>
  );
}

function statusLabel(status: Task["status"]) {
  switch (status) {
    case "new":
      return "Mới";
    case "doing":
      return "Đang làm";
    case "review":
      return "Chờ duyệt";
    case "done":
      return "Hoàn thành";
    case "paused":
      return "Tạm dừng";
    default:
      return status;
  }
}
