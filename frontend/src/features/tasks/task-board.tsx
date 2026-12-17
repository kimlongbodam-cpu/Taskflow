"use client";

import { Icon } from "@/shared/components/icon";
import {
  AvatarStack,
  PageHeading,
  PriorityBadge,
  StatusBadge,
} from "@/shared/components/ui";
import type { Task, TaskStatus } from "@/platform/types";
import { useMemo, useState } from "react";

const columns: {
  id: TaskStatus;
  label: string;
  tone: string;
}[] = [
  { id: "new", label: "Mới", tone: "blue" },
  { id: "doing", label: "Đang làm", tone: "amber" },
  { id: "review", label: "Chờ duyệt", tone: "violet" },
  { id: "done", label: "Hoàn thành", tone: "green" },
];

interface TaskBoardProps {
  tasks: Task[];
  loading?: boolean;
  error?: string | null;
  onRefresh?: () => void;
  onStatusChange: (taskId: string, status: TaskStatus) => void;
  onCreateTask: () => void;
  onEditTask?: (task: Task) => void;
  onToast: (message: string) => void;
}

export function TaskBoard({
  tasks,
  loading,
  error,
  onRefresh,
  onStatusChange,
  onCreateTask,
  onEditTask,
  onToast,
}: TaskBoardProps) {
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [projectFilter, setProjectFilter] = useState("all");
  const [query, setQuery] = useState("");

  const projectOptions = useMemo(
    () =>
      Array.from(
        new Set(tasks.map((task) => task.project).filter(Boolean) as string[]),
      ),
    [tasks],
  );

  const filteredTasks = useMemo(
    () =>
      tasks.filter((task) => {
        const matchesProject =
          projectFilter === "all" ||
          (projectFilter === "none" && !task.project) ||
          task.project === projectFilter;
        const labelText = (task.labels ?? []).map((l) => l.name).join(" ");
        const matchesQuery =
          !query ||
          `${task.title} ${task.code} ${labelText}`
            .toLocaleLowerCase("vi")
            .includes(query.toLocaleLowerCase("vi"));
        return matchesProject && matchesQuery;
      }),
    [projectFilter, query, tasks],
  );

  function moveTask(status: TaskStatus) {
    if (!draggedId) return;
    onStatusChange(draggedId, status);
    setDraggedId(null);
  }

  return (
    <div className="screen-stack board-screen">
      <PageHeading
        title="Công việc"
        subtitle={`${tasks.filter((task) => task.status !== "done").length} task đang mở · Kéo thả để cập nhật trạng thái`}
      >
        <div className="view-switcher" aria-label="Chế độ xem">
          <button type="button" className="active">
            Kanban
          </button>
          <button
            type="button"
            onClick={() => onToast("Chế độ danh sách sẽ được bổ sung")}
          >
            Danh sách
          </button>
          <button
            type="button"
            onClick={() => onToast("Mở màn hình Lịch từ sidebar")}
          >
            Lịch
          </button>
        </div>
        <button
          type="button"
          className="button button-primary"
          onClick={() => onCreateTask()}
        >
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
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Tìm theo tên hoặc mã task"
          />
        </label>
        <label className="select-control">
          <Icon name="filter" size={15} />
          <select
            value={projectFilter}
            onChange={(event) => setProjectFilter(event.target.value)}
          >
            <option value="all">Tất cả dự án</option>
            {projectOptions.map((project) => (
              <option key={project} value={project}>
                {project}
              </option>
            ))}
            <option value="none">Không thuộc dự án</option>
          </select>
        </label>
        {loading ? <span className="toolbar-hint">Đang tải…</span> : null}
      </div>

      <div className="kanban-board">
        {columns.map((column) => {
          const columnTasks = filteredTasks.filter(
            (task) => task.status === column.id,
          );
          return (
            <section
              className="kanban-column"
              key={column.id}
              onDragOver={(event) => event.preventDefault()}
              onDrop={() => moveTask(column.id)}
            >
              <header className="column-header">
                <span className={`column-dot dot-${column.tone}`} />
                <strong>{column.label}</strong>
                <span className="column-count">{columnTasks.length}</span>
              </header>
              <div className="column-tasks">
                {columnTasks.map((task) => (
                  <article
                    className={`task-card${task.reminder ? " task-watched" : ""}${task.mentionedMe ? " has-mention" : ""}${draggedId === task.id ? " dragging" : ""}`}
                    draggable
                    key={task.id}
                    onDragStart={() => setDraggedId(task.id)}
                    onDragEnd={() => setDraggedId(null)}
                    onClick={() => onEditTask?.(task)}
                    role={onEditTask ? "button" : undefined}
                    tabIndex={onEditTask ? 0 : undefined}
                    onKeyDown={(event) => {
                      if (!onEditTask) return;
                      if (event.key === "Enter" || event.key === " ") {
                        onEditTask(task);
                      }
                    }}
                  >
                    <div className="task-card-top">
                      <PriorityBadge priority={task.priority} />
                      <span className="task-code">{task.code}</span>
                      {task.mentionedMe ? (
                        <StatusBadge tone="amber">@ bạn</StatusBadge>
                      ) : null}
                      {task.reminder ? (
                        <StatusBadge tone="ai">✦ Theo dõi</StatusBadge>
                      ) : null}
                    </div>
                    <h3>{task.title}</h3>
                    {task.project ? (
                      <span className="project-chip">⌁ {task.project}</span>
                    ) : null}
                    {task.milestone ? (
                      <span className="milestone-chip" title="Milestone">
                        ◆ {task.milestone}
                      </span>
                    ) : null}
                    {task.labels && task.labels.length > 0 ? (
                      <div className="task-card-labels">
                        {task.labels.slice(0, 4).map((label) => (
                          <span
                            key={label.id}
                            className="task-card-label"
                            style={{
                              background: `${label.color}22`,
                              color: label.color,
                              borderColor: `${label.color}55`,
                            }}
                            title={label.name}
                          >
                            {label.name}
                          </span>
                        ))}
                        {task.labels.length > 4 ? (
                          <span className="task-card-label more">
                            +{task.labels.length - 4}
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                    {task.risk ? (
                      <span className="risk-copy">
                        <Icon name="warning" size={13} /> {task.risk}
                      </span>
                    ) : null}
                    {typeof task.progress === "number" ? (
                      <div
                        className="progress-line"
                        aria-label={`${task.progress}%`}
                      >
                        <span style={{ width: `${task.progress}%` }} />
                      </div>
                    ) : null}
                    {(task.commentCount ?? 0) > 0 ||
                    (task.attachmentCount ?? 0) > 0 ||
                    (task.checklistTotal ?? 0) > 0 ||
                    task.lastComment ? (
                      <div className="task-card-meta">
                        {(task.checklistTotal ?? 0) > 0 ? (
                          <span title="Checklist">
                            ✓ {task.checklistDone ?? 0}/
                            {task.checklistTotal}
                          </span>
                        ) : null}
                        {(task.commentCount ?? 0) > 0 ? (
                          <span title="Bình luận">
                            💬 {task.commentCount}
                          </span>
                        ) : null}
                        {(task.attachmentCount ?? 0) > 0 ? (
                          <span title="File đính kèm">
                            📎 {task.attachmentCount}
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                    {task.lastComment ? (
                      <p className="task-card-last-comment" title={task.lastComment.body}>
                        <strong>{task.lastComment.authorName}:</strong>{" "}
                        {task.lastComment.body}
                      </p>
                    ) : null}
                    <footer>
                      <AvatarStack people={task.assignees} />
                      <span className={task.risk ? "due-risk" : ""}>
                        <Icon name="clock" size={13} /> {task.dueLabel}
                      </span>
                    </footer>
                  </article>
                ))}
                <button
                  type="button"
                  className="add-column-task"
                  onClick={() => onCreateTask()}
                >
                  <Icon name="plus" size={14} /> Thêm task
                </button>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
