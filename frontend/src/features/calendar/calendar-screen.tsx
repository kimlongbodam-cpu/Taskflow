"use client";

import type { Priority, Task } from "@/platform/types";
import { Icon } from "@/shared/components/icon";
import {
  PageHeading,
  PriorityBadge,
  StatusBadge,
} from "@/shared/components/ui";
import { useMemo, useState } from "react";

const WEEKDAY_LABELS = [
  "Thứ Hai",
  "Thứ Ba",
  "Thứ Tư",
  "Thứ Năm",
  "Thứ Sáu",
  "Thứ Bảy",
  "Chủ Nhật",
];

function startOfWeekMonday(d: Date) {
  const date = new Date(d);
  date.setHours(0, 0, 0, 0);
  const day = date.getDay(); // 0 Sun
  const diff = day === 0 ? -6 : 1 - day;
  date.setDate(date.getDate() + diff);
  return date;
}

function addDays(d: Date, n: number) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

function sameDay(a: Date, b: Date) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function hourSlots() {
  return [8, 10, 12, 14, 16, 18];
}

function eventClass(priority: Priority, overdue: boolean) {
  if (overdue) return "calendar-event event-red";
  if (priority === "P1") return "calendar-event event-red";
  if (priority === "P2") return "calendar-event event-amber";
  return "calendar-event event-ai";
}

export function CalendarScreen({
  tasks,
  loading,
  onOpenTask,
  onCreateTask,
  onToast,
}: {
  tasks: Task[];
  loading?: boolean;
  onOpenTask?: (task: Task) => void;
  onCreateTask?: () => void;
  onToast: (message: string) => void;
}) {
  const [weekAnchor, setWeekAnchor] = useState(() => new Date());
  const weekStart = useMemo(
    () => startOfWeekMonday(weekAnchor),
    [weekAnchor],
  );
  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)),
    [weekStart],
  );
  const weekEnd = useMemo(() => {
    const e = addDays(weekStart, 6);
    e.setHours(23, 59, 59, 999);
    return e;
  }, [weekStart]);
  const today = useMemo(() => new Date(), []);
  const hours = hourSlots();

  const tasksWithDue = useMemo(() => {
    return tasks
      .filter((t) => t.dueAt)
      .map((t) => ({ task: t, due: new Date(t.dueAt) }))
      .filter(({ due }) => !Number.isNaN(due.getTime()));
  }, [tasks]);

  const weekTasks = useMemo(() => {
    return tasksWithDue.filter(
      ({ due }) => due >= weekStart && due <= weekEnd,
    );
  }, [tasksWithDue, weekStart, weekEnd]);

  const eventsByDay = useMemo(() => {
    return weekDays.map((day) =>
      weekTasks
        .filter(({ due }) => sameDay(due, day))
        .sort((a, b) => a.due.getTime() - b.due.getTime()),
    );
  }, [weekDays, weekTasks]);

  const subtitle = `${weekStart.toLocaleDateString("vi-VN")} – ${weekEnd.toLocaleDateString("vi-VN")} · ${weekTasks.length} deadline`;

  const monthLabel = weekStart.toLocaleDateString("vi-VN", {
    month: "long",
    year: "numeric",
  });

  return (
    <div className="screen-stack">
      <PageHeading title="Lịch" subtitle={subtitle}>
        <button
          type="button"
          className="button button-secondary"
          onClick={() => setWeekAnchor(addDays(weekStart, -7))}
          aria-label="Tuần trước"
        >
          ‹
        </button>
        <button
          type="button"
          className="button button-secondary"
          onClick={() => setWeekAnchor(new Date())}
        >
          {monthLabel}
        </button>
        <button
          type="button"
          className="button button-secondary"
          onClick={() => setWeekAnchor(addDays(weekStart, 7))}
          aria-label="Tuần sau"
        >
          ›
        </button>
        {onCreateTask ? (
          <button
            type="button"
            className="button button-primary"
            onClick={onCreateTask}
          >
            <Icon name="plus" size={14} /> Task
          </button>
        ) : null}
      </PageHeading>

      <section className="calendar-shell">
        <header className="calendar-week-head">
          {weekDays.map((day, index) => {
            const isToday = sameDay(day, today);
            return (
              <span className={isToday ? "today" : ""} key={day.toISOString()}>
                <small>{WEEKDAY_LABELS[index]}</small>
                <strong>{day.getDate()}</strong>
              </span>
            );
          })}
        </header>
        <div className="calendar-body">
          <div className="calendar-time">
            {hours.map((h) => (
              <span key={h}>
                {String(h).padStart(2, "0")}:00
              </span>
            ))}
          </div>
          <div className="calendar-events calendar-events-real">
            {loading ? (
              <p className="field-hint" style={{ gridColumn: "1 / -1" }}>
                Đang tải deadline…
              </p>
            ) : weekTasks.length === 0 ? (
              <p className="field-hint" style={{ gridColumn: "1 / -1" }}>
                Không có task có deadline trong tuần này.
              </p>
            ) : (
              weekDays.map((day, dayIndex) => {
                const items = eventsByDay[dayIndex];
                return items.map(({ task, due }, slot) => {
                  const hour = due.getHours() + due.getMinutes() / 60;
                  const startH = hours[0];
                  const endH = hours[hours.length - 1] + 2;
                  const ratio = Math.min(
                    1,
                    Math.max(0, (hour - startH) / (endH - startH)),
                  );
                  const row = Math.max(
                    1,
                    Math.min(hours.length, Math.floor(ratio * hours.length) + 1),
                  );
                  const overdue =
                    task.status !== "done" && due.getTime() < today.getTime();
                  return (
                    <article
                      key={task.id}
                      className={eventClass(task.priority, overdue)}
                      style={{
                        gridColumn: dayIndex + 1,
                        gridRow: `${row} / span 1`,
                        marginTop: slot > 0 ? 4 : 0,
                        cursor: onOpenTask ? "pointer" : undefined,
                      }}
                      onClick={() => onOpenTask?.(task)}
                      title={task.title}
                    >
                      <strong>
                        {task.status === "done" ? "✓ " : ""}
                        {task.title}
                      </strong>
                      <small>
                        {due.toLocaleTimeString("vi-VN", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                        {task.assignees[0]
                          ? ` · ${task.assignees[0].name}`
                          : ""}
                      </small>
                    </article>
                  );
                });
              })
            )}
          </div>
        </div>
      </section>

      <section className="panel">
        <header className="section-header panel-header">
          <div className="section-title">
            <h2>Deadline trong tuần</h2>
          </div>
          <StatusBadge tone="ai">
            {weekTasks.length} task · dữ liệu thật
          </StatusBadge>
        </header>
        <div className="deadline-list">
          {weekTasks.length === 0 ? (
            <p className="field-hint" style={{ padding: 12 }}>
              Chưa có deadline. Tạo task có ngày hạn để hiện trên lịch.
            </p>
          ) : (
            weekTasks
              .slice()
              .sort((a, b) => a.due.getTime() - b.due.getTime())
              .map(({ task, due }) => {
                const overdue =
                  task.status !== "done" && due.getTime() < today.getTime();
                return (
                  <article
                    className="deadline-row"
                    key={task.id}
                    style={{ cursor: onOpenTask ? "pointer" : undefined }}
                    onClick={() => {
                      onOpenTask?.(task);
                      if (!onOpenTask) onToast(task.title);
                    }}
                  >
                    <span className="date-tile">
                      <strong>
                        {String(due.getDate()).padStart(2, "0")}
                      </strong>
                      <small>
                        {
                          WEEKDAY_LABELS[
                            (due.getDay() + 6) % 7
                          ] /* Mon=0 */
                        }
                      </small>
                    </span>
                    <span className="deadline-copy">
                      <strong>
                        {overdue ? "⚠ " : ""}
                        {task.title}
                      </strong>
                      <small>
                        {due.toLocaleString("vi-VN", {
                          hour: "2-digit",
                          minute: "2-digit",
                          weekday: "short",
                          day: "2-digit",
                          month: "2-digit",
                        })}
                        {task.project ? ` · ${task.project}` : ""}
                        {task.assignees.length
                          ? ` · ${task.assignees.map((a) => a.name).join(", ")}`
                          : ""}
                      </small>
                    </span>
                    <PriorityBadge priority={task.priority} />
                  </article>
                );
              })
          )}
        </div>
      </section>
    </div>
  );
}
