"use client";

import { MilestoneModal } from "@/features/projects/milestone-modal";
import { ProjectResultsSection } from "@/features/projects/project-results-section";
import {
  ProjectEditModal,
  type ProjectEditInput,
} from "@/features/projects/project-edit-modal";
import type {
  Department,
  Milestone,
  Project,
  Task,
  TaskStatus,
} from "@/platform/types";
import { Icon } from "@/shared/components/icon";
import {
  AvatarStack,
  PageHeading,
  PriorityBadge,
  StatusBadge,
} from "@/shared/components/ui";
import Link from "next/link";
import { useMemo, useState } from "react";

const healthCopy = {
  "on-track": { label: "Đúng tiến độ", tone: "green" as const },
  risk: { label: "Rủi ro", tone: "amber" as const },
  done: { label: "Hoàn thành", tone: "green" as const },
};

const statusLabel: Record<TaskStatus, string> = {
  new: "Mới",
  doing: "Đang làm",
  review: "Chờ duyệt",
  done: "Hoàn thành",
  paused: "Tạm dừng",
};

const statusTone: Record<
  TaskStatus,
  "blue" | "amber" | "ai" | "green" | "gray"
> = {
  new: "blue",
  doing: "amber",
  review: "ai",
  done: "green",
  paused: "gray",
};

interface ProjectDetailScreenProps {
  project: Project | null;
  tasks: Task[];
  departments: Department[];
  loading?: boolean;
  error?: string | null;
  onRefresh?: () => void;
  onCreateTask: (projectId: string) => void;
  onEditTask?: (task: Task) => void;
  onCreateMilestone: (input: {
    title: string;
    dueAt: string;
  }) => Promise<void>;
  onToggleMilestone: (milestoneId: string, done: boolean) => Promise<void>;
  /** Group deadline tasks without a milestone into weekly milestones */
  onAutoMilestones?: () => Promise<void>;
  onUpdateProject: (input: ProjectEditInput) => Promise<void>;
  onDeleteProject: () => Promise<void>;
  onToast: (message: string) => void;
}

export function ProjectDetailScreen({
  project,
  tasks,
  departments,
  loading,
  error,
  onRefresh,
  onCreateTask,
  onEditTask,
  onCreateMilestone,
  onToggleMilestone,
  onAutoMilestones,
  onUpdateProject,
  onDeleteProject,
  onToast,
}: ProjectDetailScreenProps) {
  const [milestoneOpen, setMilestoneOpen] = useState(false);
  const [autoRunning, setAutoRunning] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const stats = useMemo(() => {
    const byStatus: Record<TaskStatus, number> = {
      new: 0,
      doing: 0,
      review: 0,
      done: 0,
      paused: 0,
    };
    for (const task of tasks) {
      byStatus[task.status] = (byStatus[task.status] ?? 0) + 1;
    }
    const total = tasks.length;
    const done = byStatus.done;
    const open = total - done;
    const progress =
      total === 0 ? (project?.progress ?? 0) : Math.round((done / total) * 100);
    return { byStatus, total, done, open, progress };
  }, [tasks, project?.progress]);

  if (loading && !project) {
    return (
      <div className="screen-stack">
        <p className="toolbar-hint">Đang tải chi tiết dự án…</p>
      </div>
    );
  }

  if (error && !project) {
    return (
      <div className="screen-stack">
        <div className="inline-banner error">
          <span>{error}</span>
          {onRefresh ? (
            <button
              type="button"
              className="button button-secondary button-sm"
              onClick={onRefresh}
            >
              Thử lại
            </button>
          ) : null}
        </div>
        <Link href="/projects" className="text-button">
          ← Quay lại danh sách dự án
        </Link>
      </div>
    );
  }

  if (!project) {
    return (
      <div className="screen-stack">
        <p>Không tìm thấy dự án.</p>
        <Link href="/projects" className="text-button">
          ← Quay lại danh sách dự án
        </Link>
      </div>
    );
  }

  const health = healthCopy[project.health];
  const milestones: Milestone[] = project.milestones ?? [];
  const projectName = project.name;
  const unlinkedWithDue = tasks.filter(
    (task) =>
      task.dueAt && (!task.milestoneId || !milestones.some((m) => m.id === task.milestoneId)),
  ).length;
  const taskGroups = [
    ...milestones.map((item) => ({
      key: item.id,
      title: item.title,
      meta: `${item.dueLabel} · ${tasks.filter((t) => t.milestoneId === item.id && t.status === "done").length}/${tasks.filter((t) => t.milestoneId === item.id).length} task xong`,
      done: item.isDone,
      tasks: tasks.filter((task) => task.milestoneId === item.id),
    })),
    {
      key: "none",
      title: "Chưa gắn milestone",
      meta: "",
      done: false,
      tasks: tasks.filter(
        (task) =>
          !task.milestoneId ||
          !milestones.some((item) => item.id === task.milestoneId),
      ),
    },
  ].filter((group) => group.tasks.length > 0);

  async function handleDelete() {
    if (deleting) return;
    const ok = window.confirm(
      `Xóa mềm dự án “${projectName}”? Task vẫn giữ lại nhưng không còn gắn UI project.`,
    );
    if (!ok) return;
    setDeleting(true);
    try {
      await onDeleteProject();
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="screen-stack">
      <PageHeading
        title={project.name}
        subtitle={`${project.department} · Hạn ${project.dueLabel} · ${stats.done}/${stats.total} task xong`}
      >
        <Link href="/projects" className="button button-secondary">
          ← Dự án
        </Link>
        <button
          type="button"
          className="button button-secondary"
          onClick={() => setEditOpen(true)}
        >
          Sửa
        </button>
        <button
          type="button"
          className="button button-secondary"
          onClick={() => void handleDelete()}
          disabled={deleting}
        >
          {deleting ? "Đang xóa…" : "Xóa"}
        </button>
        <button
          type="button"
          className="button button-primary"
          onClick={() => onCreateTask(project.id)}
        >
          <Icon name="plus" size={16} /> Thêm task
        </button>
      </PageHeading>

      {error ? (
        <div className="inline-banner error">
          <span>{error}</span>
          {onRefresh ? (
            <button
              type="button"
              className="button button-secondary button-sm"
              onClick={onRefresh}
            >
              Tải lại
            </button>
          ) : null}
        </div>
      ) : null}

      <section className="project-detail-hero">
        <div className="project-detail-meta">
          <StatusBadge tone="blue">{project.department}</StatusBadge>
          <StatusBadge tone={health.tone}>{health.label}</StatusBadge>
          {project.status ? (
            <StatusBadge tone="gray">{project.status}</StatusBadge>
          ) : null}
        </div>
        <p className="project-detail-desc">
          {project.description || "Chưa có mô tả dự án."}
        </p>
        <div className="project-detail-progress-block">
          <div className="project-detail-progress-head">
            <strong>Tiến độ</strong>
            <span>{stats.progress}%</span>
          </div>
          <div className="progress-line project-detail-bar">
            <span style={{ width: `${stats.progress}%` }} />
          </div>
          <div className="project-detail-kpis">
            <article>
              <small>Tổng task</small>
              <strong>{stats.total}</strong>
            </article>
            <article>
              <small>Đang mở</small>
              <strong>{stats.open}</strong>
            </article>
            <article>
              <small>Hoàn thành</small>
              <strong>{stats.done}</strong>
            </article>
            <article>
              <small>Owner</small>
              <strong>{project.members[0]?.name ?? "—"}</strong>
            </article>
          </div>
        </div>
        <div className="project-detail-status-chips">
          {(Object.keys(statusLabel) as TaskStatus[]).map((status) => (
            <span key={status} className="project-status-chip">
              <StatusBadge tone={statusTone[status]}>
                {statusLabel[status]}
              </StatusBadge>
              <em>{stats.byStatus[status]}</em>
            </span>
          ))}
        </div>
      </section>

      <div className="project-detail-grid">
        <section className="panel">
          <header className="section-header panel-header">
            <div className="section-title">
              <h2>Task trong dự án</h2>
            </div>
            <button
              type="button"
              className="button button-secondary button-sm"
              onClick={() => onCreateTask(project.id)}
            >
              <Icon name="plus" size={14} /> Task
            </button>
          </header>

          {loading ? (
            <p className="field-hint">Đang tải task…</p>
          ) : tasks.length === 0 ? (
            <div className="empty-project-tasks">
              <p>Chưa có task trong dự án này.</p>
              <button
                type="button"
                className="button button-primary button-sm"
                onClick={() => onCreateTask(project.id)}
              >
                Tạo task đầu tiên
              </button>
            </div>
          ) : (
            <div className="project-task-list">
              {taskGroups.map((group) => (
                <div className="milestone-group" key={group.key}>
                  <header className={`milestone-group-head${group.done ? " done" : ""}`}>
                    <span className="milestone-group-dot" />
                    <strong>{group.title}</strong>
                    {group.meta ? <small>{group.meta}</small> : null}
                  </header>
              {group.tasks.map((task) => (
                <article
                  className={`project-task-row${onEditTask ? " clickable" : ""}`}
                  key={task.id}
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
                  <div className="project-task-main">
                    <div className="project-task-top">
                      <PriorityBadge priority={task.priority} />
                      <StatusBadge tone={statusTone[task.status]}>
                        {statusLabel[task.status]}
                      </StatusBadge>
                      <span className="task-code">{task.code}</span>
                      {task.mentionedMe ? (
                        <StatusBadge tone="amber">@ bạn</StatusBadge>
                      ) : null}
                    </div>
                    <strong>{task.title}</strong>
                    {task.labels && task.labels.length > 0 ? (
                      <div className="task-card-labels">
                        {task.labels.slice(0, 3).map((label) => (
                          <span
                            key={label.id}
                            className="task-card-label"
                            style={{
                              background: `${label.color}22`,
                              color: label.color,
                              borderColor: `${label.color}55`,
                            }}
                          >
                            {label.name}
                          </span>
                        ))}
                      </div>
                    ) : null}
                    {(task.commentCount ?? 0) > 0 ||
                    (task.attachmentCount ?? 0) > 0 ? (
                      <div className="task-card-meta">
                        {(task.commentCount ?? 0) > 0 ? (
                          <span>💬 {task.commentCount}</span>
                        ) : null}
                        {(task.attachmentCount ?? 0) > 0 ? (
                          <span>📎 {task.attachmentCount}</span>
                        ) : null}
                      </div>
                    ) : null}
                    {typeof task.progress === "number" ? (
                      <div
                        className="progress-line"
                        aria-label={`${task.progress}%`}
                      >
                        <span style={{ width: `${task.progress}%` }} />
                      </div>
                    ) : null}
                  </div>
                  <footer>
                    <AvatarStack people={task.assignees} />
                    <span>
                      <Icon name="clock" size={13} /> {task.dueLabel}
                    </span>
                  </footer>
                </article>
              ))}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="panel">
          <header className="section-header panel-header">
            <div className="section-title">
              <h2>Milestone</h2>
            </div>
            <div className="panel-header-actions">
              {onAutoMilestones ? (
                <button
                  type="button"
                  className="button button-secondary button-sm"
                  disabled={autoRunning || unlinkedWithDue === 0}
                  title={
                    unlinkedWithDue > 0
                      ? `Nhóm ${unlinkedWithDue} task chưa gắn milestone theo tuần hạn chót`
                      : "Mọi task có hạn chót đều đã gắn milestone"
                  }
                  onClick={() => {
                    setAutoRunning(true);
                    void onAutoMilestones().finally(() => setAutoRunning(false));
                  }}
                >
                  <Icon name="sparkles" size={14} />{" "}
                  {autoRunning ? "Đang tạo…" : "Tạo từ task"}
                  {unlinkedWithDue > 0 ? (
                    <span className="count-pill">{unlinkedWithDue}</span>
                  ) : null}
                </button>
              ) : null}
              <button
                type="button"
                className="button button-secondary button-sm button-icon-sm"
                onClick={() => setMilestoneOpen(true)}
                aria-label="Thêm milestone"
                title="Thêm milestone"
              >
                <Icon name="plus" size={14} />
              </button>
            </div>
          </header>
          {milestones.length === 0 ? (
            <p className="field-hint">Chưa có milestone.</p>
          ) : (
            <div className="milestone-track project-detail-milestones">
              {milestones.map((item) => (
                <button
                  type="button"
                  className={`milestone milestone-clickable${item.isDone ? " done" : ""}`}
                  key={item.id}
                  onClick={() => {
                    void onToggleMilestone(item.id, !item.isDone).catch(() =>
                      onToast("Không cập nhật được milestone"),
                    );
                  }}
                  title={
                    item.isDone
                      ? "Bỏ đánh dấu hoàn thành"
                      : "Đánh dấu hoàn thành"
                  }
                >
                  <span className="milestone-dot" />
                  <strong>{item.title}</strong>
                  <small>
                    {item.isDone
                      ? "Xong · "
                      : item.taskCount > 0
                        ? "Tự xong khi hết task · "
                        : "Click để hoàn thành · "}
                    {item.dueLabel}
                  </small>
                  {item.taskCount > 0 ? (
                    <small className="mono">
                      {item.doneTaskCount}/{item.taskCount} task
                    </small>
                  ) : null}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            className="button button-primary button-sm milestone-add-button"
            onClick={() => setMilestoneOpen(true)}
          >
            <Icon name="plus" size={14} /> Thêm milestone
          </button>
          {onAutoMilestones && unlinkedWithDue === 0 ? (
            <p className="field-hint milestone-auto-hint">
              “Tạo từ task” sẽ sáng lên khi có task có hạn chót chưa gắn
              milestone.
            </p>
          ) : null}
        </section>
      </div>

      <ProjectResultsSection
        projectId={project.id}
        tasks={tasks}
        onOpenTask={onEditTask}
        onToast={onToast}
      />

      <MilestoneModal
        open={milestoneOpen}
        onClose={() => setMilestoneOpen(false)}
        onCreate={onCreateMilestone}
      />
      <ProjectEditModal
        open={editOpen}
        project={project}
        departments={departments}
        onClose={() => setEditOpen(false)}
        onSave={onUpdateProject}
      />
    </div>
  );
}
