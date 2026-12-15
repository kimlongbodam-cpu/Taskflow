"use client";

import { DueLabel, TaskCard } from "@/features/tasks/task-card";
import { PRIORITY_LABEL, STATUS_LABEL, STATUS_ORDER } from "@/platform/tasks/map-task";
import type { Person, Project, Task, TaskStatus } from "@/platform/types";
import { Icon } from "@/shared/components/icon";
import { AvatarStack, PageHeading, PriorityBadge, StatusBadge } from "@/shared/components/ui";
import { useMemo, useState } from "react";

const COLUMN_TONE: Record<TaskStatus, string> = {
  new: "blue",
  doing: "amber",
  review: "violet",
  done: "green",
};

const PRIORITY_RANK = { P1: 0, P2: 1, P3: 2, P4: 3 } as const;

interface TaskBoardProps {
  tasks: Task[];
  members: Person[];
  projects: Project[];
  currentUserId?: string;
  loading?: boolean;
  error?: string | null;
  onRefresh?: () => void;
  onStatusChange: (taskId: string, status: TaskStatus) => void;
  onCreateTask: () => void;
  onEditTask: (task: Task) => void;
}

export function TaskBoard({
  tasks,
  members,
  projects,
  currentUserId,
  loading,
  error,
  onRefresh,
  onStatusChange,
  onCreateTask,
  onEditTask,
}: TaskBoardProps) {
  const [view, setView] = useState<"kanban" | "list">("kanban");
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [projectFilter, setProjectFilter] = useState("all");
  const [assigneeFilter, setAssigneeFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [hideDone, setHideDone] = useState(false);

  const filteredTasks = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("vi");
    return tasks.filter((task) => {
      if (hideDone && task.status === "done") return false;
      if (projectFilter === "none" ? task.projectId : projectFilter !== "all" && task.projectId !== projectFilter) {
        return false;
      }
      if (assigneeFilter === "unassigned" && task.assignees.length > 0) return false;
      if (
        assigneeFilter !== "all" &&
        assigneeFilter !== "unassigned" &&
        !task.assignees.some((p) => p.id === assigneeFilter)
      ) {
        return false;
      }
      if (!q) return true;
      const labels = (task.labels ?? []).map((l) => l.name).join(" ");
      return `${task.title} ${task.code} ${labels}`.toLocaleLowerCase("vi").includes(q);
    });
  }, [tasks, query, projectFilter, assigneeFilter, hideDone]);

  const sortedForList = useMemo(
    () =>
      [...filteredTasks].sort((a, b) => {
        if ((a.status === "done") !== (b.status === "done")) return a.status === "done" ? 1 : -1;
        const ad = a.dueAt ? new Date(a.dueAt).getTime() : Infinity;
        const bd = b.dueAt ? new Date(b.dueAt).getTime() : Infinity;
        if (ad !== bd) return ad - bd;
        return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
      }),
    [filteredTasks],
  );

  const openCount = tasks.filter((t) => t.status !== "done").length;
  const overdueCount = tasks.filter((t) => t.dueState === "overdue").length;

  function moveTask(status: TaskStatus) {
    if (!draggedId) return;
    onStatusChange(draggedId, status);
    setDraggedId(null);
  }

  return (
    <div className="screen-stack board-screen">
      <PageHeading
        title="Tất cả task"
        subtitle={`${openCount} task đang mở${overdueCount ? ` · ${overdueCount} quá hạn` : ""} · Kéo thả thẻ để đổi trạng thái`}
      >
        <div className="view-switcher" aria-label="Chế độ xem">
          <button type="button" className={view === "kanban" ? "active" : ""} onClick={() => setView("kanban")}>
            Kanban
          </button>
          <button type="button" className={view === "list" ? "active" : ""} onClick={() => setView("list")}>
            Danh sách
          </button>
        </div>
        <button type="button" className="button button-primary" onClick={() => onCreateTask()}>
          <Icon name="plus" size={16} /> Tạo task
        </button>
      </PageHeading>

      {error ? (
        <div className="inline-banner error">
          <span>{error}</span>
          {onRefresh ? (
            <button type="button" className="button button-secondary button-sm" onClick={onRefresh}>
              Thử lại
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="board-toolbar">
        <label className="compact-search">
          <Icon name="search" size={15} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Tìm theo tên, mã (#12) hoặc nhãn" />
        </label>
        <label className="select-control">
          <Icon name="filter" size={15} />
          <select value={assigneeFilter} onChange={(e) => setAssigneeFilter(e.target.value)} aria-label="Người làm">
            <option value="all">Mọi người</option>
            {currentUserId ? <option value={currentUserId}>Việc của tôi</option> : null}
            {members
              .filter((m) => m.id !== currentUserId)
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            <option value="unassigned">Chưa giao cho ai</option>
          </select>
        </label>
        <label className="select-control">
          <Icon name="projects" size={15} />
          <select value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)} aria-label="Dự án">
            <option value="all">Tất cả dự án</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
            <option value="none">Không thuộc dự án</option>
          </select>
        </label>
        <label className="checkbox-control">
          <input type="checkbox" checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} />
          Ẩn task đã xong
        </label>
        {loading ? <span className="toolbar-hint">Đang tải…</span> : null}
      </div>

      {view === "kanban" ? (
        <div className="kanban-board">
          {STATUS_ORDER.filter((s) => !(hideDone && s === "done")).map((status) => {
            const columnTasks = filteredTasks.filter((task) => task.status === status);
            return (
              <section
                className="kanban-column"
                key={status}
                onDragOver={(event) => event.preventDefault()}
                onDrop={() => moveTask(status)}
              >
                <header className="column-header">
                  <span className={`column-dot dot-${COLUMN_TONE[status]}`} />
                  <strong>{STATUS_LABEL[status]}</strong>
                  <span className="column-count">{columnTasks.length}</span>
                </header>
                <div className="column-tasks">
                  {columnTasks.map((task) => (
                    <TaskCard
                      key={task.id}
                      task={task}
                      onOpen={onEditTask}
                      draggable
                      dragging={draggedId === task.id}
                      onDragStart={() => setDraggedId(task.id)}
                      onDragEnd={() => setDraggedId(null)}
                    />
                  ))}
                  {status === "new" ? (
                    <button type="button" className="add-column-task" onClick={() => onCreateTask()}>
                      <Icon name="plus" size={14} /> Thêm task
                    </button>
                  ) : null}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <div className="panel task-table-wrap">
          {sortedForList.length === 0 ? (
            <p className="field-hint">Không có task nào khớp bộ lọc.</p>
          ) : (
            <table className="task-table">
              <thead>
                <tr>
                  <th>Task</th>
                  <th>Trạng thái</th>
                  <th>Ưu tiên</th>
                  <th>Người làm</th>
                  <th>Checklist</th>
                  <th>Hạn</th>
                </tr>
              </thead>
              <tbody>
                {sortedForList.map((task) => (
                  <tr
                    key={task.id}
                    className={task.status === "done" ? "row-done" : ""}
                    onClick={() => onEditTask(task)}
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") onEditTask(task);
                    }}
                  >
                    <td>
                      <span className="task-code">{task.code}</span> <strong>{task.title}</strong>
                      {task.project ? <small className="row-project">{task.project}</small> : null}
                    </td>
                    <td>
                      <select
                        className="inline-select"
                        value={task.status}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => onStatusChange(task.id, e.target.value as TaskStatus)}
                        aria-label="Trạng thái"
                      >
                        {STATUS_ORDER.map((s) => (
                          <option key={s} value={s}>
                            {STATUS_LABEL[s]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td title={PRIORITY_LABEL[task.priority]}>
                      <PriorityBadge priority={task.priority} />
                    </td>
                    <td>
                      {task.assignees.length ? <AvatarStack people={task.assignees} /> : <StatusBadge tone="gray">Chưa giao</StatusBadge>}
                    </td>
                    <td>{task.checklistTotal ? `${task.checklistDone ?? 0}/${task.checklistTotal}` : "—"}</td>
                    <td>
                      <DueLabel task={task} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
