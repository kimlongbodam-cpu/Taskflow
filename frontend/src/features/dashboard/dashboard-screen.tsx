"use client";

import { DueLabel } from "@/features/tasks/task-card";
import type { DueState, Task } from "@/platform/types";
import { Icon, type IconName } from "@/shared/components/icon";
import { AvatarStack, PageHeading, PriorityBadge } from "@/shared/components/ui";
import { useMemo, useState } from "react";

type Scope = "mine" | "team";

const SECTIONS: { state: DueState; title: string; empty: string; tone: string }[] = [
  { state: "overdue", title: "Quá hạn", empty: "Không có việc quá hạn. Tốt lắm!", tone: "red" },
  { state: "today", title: "Hôm nay", empty: "Hôm nay không có việc đến hạn.", tone: "amber" },
  { state: "week", title: "7 ngày tới", empty: "Tuần này chưa có việc đến hạn.", tone: "blue" },
  { state: "none", title: "Chưa đặt hạn", empty: "Mọi việc đều đã có hạn chót.", tone: "gray" },
  { state: "later", title: "Sau này", empty: "", tone: "gray" },
];

const PRIORITY_RANK = { P1: 0, P2: 1, P3: 2, P4: 3 } as const;

interface DashboardScreenProps {
  userId?: string;
  userName?: string;
  tasks: Task[];
  loading: boolean;
  onCreateTask: () => void;
  onOpenTask: (task: Task) => void;
  onMarkDone: (task: Task) => void;
}

export function DashboardScreen({ userId, userName, tasks, loading, onCreateTask, onOpenTask, onMarkDone }: DashboardScreenProps) {
  const [scope, setScope] = useState<Scope>("mine");

  const scoped = useMemo(
    () => (scope === "mine" ? tasks.filter((t) => t.assignees.some((a) => a.id === userId)) : tasks),
    [scope, tasks, userId],
  );

  const groups = useMemo(() => {
    const map = new Map<DueState, Task[]>();
    for (const task of scoped) {
      if (task.dueState === "done") continue;
      const list = map.get(task.dueState) ?? [];
      list.push(task);
      map.set(task.dueState, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => {
        const ad = a.dueAt ? new Date(a.dueAt).getTime() : 0;
        const bd = b.dueAt ? new Date(b.dueAt).getTime() : 0;
        return ad - bd || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
      });
    }
    return map;
  }, [scoped]);

  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const doneThisWeek = scoped.filter((t) => t.status === "done" && t.completedAt && new Date(t.completedAt).getTime() >= weekAgo).length;
  const count = (s: DueState) => groups.get(s)?.length ?? 0;

  const kpis: { label: string; value: number; note: string; tone: string; icon: IconName }[] = [
    { label: "Quá hạn", value: count("overdue"), note: "Cần xử lý ngay", tone: "red", icon: "warning" },
    { label: "Đến hạn hôm nay", value: count("today"), note: "Hoàn thành trước cuối ngày", tone: "amber", icon: "clock" },
    { label: "7 ngày tới", value: count("week"), note: "Sắp tới hạn", tone: "blue", icon: "calendar" },
    { label: "Đang mở", value: scoped.filter((t) => t.status !== "done").length, note: `${doneThisWeek} việc xong trong 7 ngày qua`, tone: "green", icon: "tasks" },
  ];

  const subtitle =
    count("overdue") > 0
      ? `Có ${count("overdue")} việc quá hạn${count("today") ? ` và ${count("today")} việc đến hạn hôm nay` : ""}`
      : count("today") > 0
        ? `Có ${count("today")} việc đến hạn hôm nay`
        : "Không có việc gấp — mọi thứ đang đúng tiến độ";

  return (
    <div className="screen-stack">
      <PageHeading title={`Chào ${userName ?? "bạn"} 👋`} subtitle={loading ? "Đang tải…" : subtitle}>
        <div className="view-switcher" aria-label="Phạm vi">
          <button type="button" className={scope === "mine" ? "active" : ""} onClick={() => setScope("mine")}>
            Việc của tôi
          </button>
          <button type="button" className={scope === "team" ? "active" : ""} onClick={() => setScope("team")}>
            Cả team
          </button>
        </div>
        <button type="button" className="button button-primary" onClick={onCreateTask}>
          <Icon name="plus" size={16} /> Tạo task
        </button>
      </PageHeading>

      <section className="kpi-grid" aria-label="Tóm tắt">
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

      {SECTIONS.filter((s) => s.state !== "later" || count("later") > 0).map((section) => {
        const list = groups.get(section.state) ?? [];
        return (
          <section className={`panel todo-section todo-${section.tone}`} key={section.state}>
            <header className="todo-section-head">
              <h2>{section.title}</h2>
              <span className="column-count">{list.length}</span>
            </header>
            {list.length === 0 ? (
              <p className="field-hint">{section.empty}</p>
            ) : (
              <ul className="todo-list">
                {list.map((task) => (
                  <li key={task.id} className="todo-row">
                    <button
                      type="button"
                      className="todo-check"
                      aria-label={`Đánh dấu xong ${task.title}`}
                      title="Đánh dấu xong"
                      onClick={() => onMarkDone(task)}
                    >
                      <Icon name="check" size={14} />
                    </button>
                    <button type="button" className="todo-main" onClick={() => onOpenTask(task)}>
                      <span className="todo-title">
                        <span className="task-code">{task.code}</span> {task.title}
                      </span>
                      <span className="todo-meta">
                        <PriorityBadge priority={task.priority} />
                        {task.project ? <span className="project-chip">⌁ {task.project}</span> : null}
                        {task.checklistTotal ? (
                          <span>
                            ✓ {task.checklistDone ?? 0}/{task.checklistTotal}
                          </span>
                        ) : null}
                        {task.status === "review" ? <span className="badge badge-blue">Chờ duyệt</span> : null}
                      </span>
                    </button>
                    {scope === "team" ? <AvatarStack people={task.assignees} /> : null}
                    <DueLabel task={task} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
