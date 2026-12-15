"use client";

import { STATUS_LABEL } from "@/platform/tasks/map-task";
import type { DueState, Task } from "@/platform/types";
import { Icon } from "@/shared/components/icon";
import { AvatarStack, PriorityBadge, StatusBadge } from "@/shared/components/ui";
import type { DragEvent } from "react";

export const DUE_CLASS: Record<DueState, string> = {
  overdue: "due-overdue",
  today: "due-today",
  week: "",
  later: "",
  none: "",
  done: "",
};

export function DueLabel({ task }: { task: Task }) {
  if (!task.dueAt) return <span className="due-none">Không hạn</span>;
  const prefix = task.dueState === "overdue" ? "Quá hạn · " : task.dueState === "today" ? "Hôm nay · " : "";
  return (
    <span className={DUE_CLASS[task.dueState]}>
      <Icon name="clock" size={13} /> {prefix}
      {task.dueLabel}
    </span>
  );
}

interface TaskCardProps {
  task: Task;
  onOpen?: (task: Task) => void;
  showStatus?: boolean;
  draggable?: boolean;
  dragging?: boolean;
  onDragStart?: (event: DragEvent) => void;
  onDragEnd?: () => void;
}

export function TaskCard({ task, onOpen, showStatus, draggable, dragging, onDragStart, onDragEnd }: TaskCardProps) {
  return (
    <article
      className={`task-card${task.mentionedMe ? " has-mention" : ""}${dragging ? " dragging" : ""}${task.dueState === "overdue" ? " task-overdue" : ""}`}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onClick={() => onOpen?.(task)}
      role={onOpen ? "button" : undefined}
      tabIndex={onOpen ? 0 : undefined}
      onKeyDown={(event) => {
        if (onOpen && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          onOpen(task);
        }
      }}
    >
      <div className="task-card-top">
        <PriorityBadge priority={task.priority} />
        <span className="task-code">{task.code}</span>
        {showStatus ? <StatusBadge tone={task.status === "done" ? "green" : "gray"}>{STATUS_LABEL[task.status]}</StatusBadge> : null}
        {task.mentionedMe ? <StatusBadge tone="amber">@ bạn</StatusBadge> : null}
      </div>
      <h3>{task.title}</h3>
      {task.project ? <span className="project-chip">⌁ {task.project}</span> : null}
      {task.labels && task.labels.length > 0 ? (
        <div className="task-card-labels">
          {task.labels.slice(0, 4).map((label) => (
            <span
              key={label.id}
              className="task-card-label"
              style={{ background: `${label.color}22`, color: label.color, borderColor: `${label.color}55` }}
            >
              {label.name}
            </span>
          ))}
        </div>
      ) : null}
      {(task.checklistTotal ?? 0) > 0 ? (
        <div className="progress-line" aria-label={`${task.progress ?? 0}%`}>
          <span style={{ width: `${task.progress ?? 0}%` }} />
        </div>
      ) : null}
      {(task.checklistTotal ?? 0) > 0 || (task.commentCount ?? 0) > 0 || (task.attachmentCount ?? 0) > 0 ? (
        <div className="task-card-meta">
          {(task.checklistTotal ?? 0) > 0 ? (
            <span title="Checklist">
              ✓ {task.checklistDone ?? 0}/{task.checklistTotal}
            </span>
          ) : null}
          {(task.commentCount ?? 0) > 0 ? <span title="Bình luận">💬 {task.commentCount}</span> : null}
          {(task.attachmentCount ?? 0) > 0 ? <span title="File đính kèm">📎 {task.attachmentCount}</span> : null}
        </div>
      ) : null}
      <footer>
        <AvatarStack people={task.assignees} />
        <DueLabel task={task} />
      </footer>
    </article>
  );
}
