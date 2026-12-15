"use client";

import { ProjectFormModal, type ProjectFormValues } from "@/features/projects/project-form-modal";
import { TaskCard } from "@/features/tasks/task-card";
import { PROJECT_STATUS_LABEL } from "@/platform/projects/map-project";
import { STATUS_LABEL, STATUS_ORDER } from "@/platform/tasks/map-task";
import type { Person, Project, Task } from "@/platform/types";
import { Icon } from "@/shared/components/icon";
import { Avatar, PageHeading } from "@/shared/components/ui";
import Link from "next/link";
import { useState } from "react";

interface ProjectDetailScreenProps {
  project: Project;
  tasks: Task[];
  members: Person[];
  canManage: boolean;
  onCreateTask: () => void;
  onOpenTask: (task: Task) => void;
  onUpdate: (values: ProjectFormValues) => Promise<void>;
  onDelete: () => Promise<void>;
}

export function ProjectDetailScreen({ project, tasks, members, canManage, onCreateTask, onOpenTask, onUpdate, onDelete }: ProjectDetailScreenProps) {
  const [editOpen, setEditOpen] = useState(false);

  return (
    <div className="screen-stack">
      <Link href="/projects" className="back-link">
        ← Tất cả dự án
      </Link>
      <PageHeading title={project.name} subtitle={`${PROJECT_STATUS_LABEL[project.status]} · ${project.taskSummary}`}>
        {canManage ? (
          <>
            <button type="button" className="button button-secondary" onClick={() => setEditOpen(true)}>
              Sửa
            </button>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => {
                if (window.confirm(`Xóa dự án “${project.name}”? Các task trong dự án vẫn được giữ lại.`)) void onDelete();
              }}
            >
              Xóa
            </button>
          </>
        ) : null}
        <button type="button" className="button button-primary" onClick={onCreateTask}>
          <Icon name="plus" size={16} /> Thêm task
        </button>
      </PageHeading>

      <section className="panel project-summary">
        <div className="project-summary-owner">
          <Avatar person={project.owner} />
          <span>
            <small>Phụ trách</small>
            <strong>{project.owner.name}</strong>
          </span>
        </div>
        <div>
          <small>Hạn chót</small>
          <strong>{project.dueLabel}</strong>
        </div>
        <div className="project-summary-progress">
          <small>Tiến độ ({project.taskStats.done}/{project.taskStats.total} task xong)</small>
          <div className="project-progress">
            <div className="progress-line">
              <span style={{ width: `${project.progress}%` }} />
            </div>
            <strong>{project.progress}%</strong>
          </div>
        </div>
        {project.description ? <p className="project-summary-desc">{project.description}</p> : null}
      </section>

      <div className="kanban-board">
        {STATUS_ORDER.map((status) => {
          const list = tasks.filter((t) => t.status === status);
          return (
            <section className="kanban-column" key={status}>
              <header className="column-header">
                <strong>{STATUS_LABEL[status]}</strong>
                <span className="column-count">{list.length}</span>
              </header>
              <div className="column-tasks">
                {list.map((task) => (
                  <TaskCard key={task.id} task={task} onOpen={onOpenTask} />
                ))}
                {list.length === 0 ? <p className="field-hint">Trống</p> : null}
              </div>
            </section>
          );
        })}
      </div>

      <ProjectFormModal open={editOpen} project={project} members={members} onClose={() => setEditOpen(false)} onSubmit={onUpdate} />
    </div>
  );
}
