"use client";

import { ProjectFormModal } from "@/features/projects/project-form-modal";
import { PROJECT_STATUS_LABEL } from "@/platform/projects/map-project";
import type { CreateProjectInput, Person, Project, ProjectStatusApi } from "@/platform/types";
import { Icon } from "@/shared/components/icon";
import { Avatar, PageHeading, StatusBadge } from "@/shared/components/ui";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

const STATUS_TONE: Record<ProjectStatusApi, "blue" | "amber" | "green"> = {
  ACTIVE: "blue",
  PAUSED: "amber",
  DONE: "green",
};

interface ProjectsScreenProps {
  projects: Project[];
  loading: boolean;
  error: string | null;
  members: Person[];
  currentUserId?: string;
  canManage: boolean;
  onRefresh: () => void;
  onCreateProject: (input: CreateProjectInput) => Promise<void>;
}

export function ProjectsScreen({ projects, loading, error, members, currentUserId, canManage, onRefresh, onCreateProject }: ProjectsScreenProps) {
  const router = useRouter();
  const [filter, setFilter] = useState<"open" | "DONE" | "all">("open");
  const [modalOpen, setModalOpen] = useState(false);

  const filtered = useMemo(
    () =>
      projects.filter((p) => (filter === "all" ? true : filter === "DONE" ? p.status === "DONE" : p.status !== "DONE")),
    [projects, filter],
  );
  const overdue = projects.reduce((sum, p) => sum + p.taskStats.overdue, 0);

  return (
    <div className="screen-stack">
      <PageHeading
        title="Dự án"
        subtitle={`${projects.filter((p) => p.status !== "DONE").length} dự án đang chạy${overdue ? ` · ${overdue} task quá hạn` : ""}`}
      >
        <div className="view-switcher">
          {(
            [
              ["open", "Đang chạy"],
              ["DONE", "Đã xong"],
              ["all", "Tất cả"],
            ] as const
          ).map(([value, label]) => (
            <button type="button" className={filter === value ? "active" : ""} key={value} onClick={() => setFilter(value)}>
              {label}
            </button>
          ))}
        </div>
        {canManage ? (
          <button type="button" className="button button-primary" onClick={() => setModalOpen(true)}>
            <Icon name="plus" size={16} /> Tạo dự án
          </button>
        ) : null}
      </PageHeading>

      {error ? (
        <div className="inline-banner error">
          <span>{error}</span>
          <button type="button" className="button button-secondary button-sm" onClick={onRefresh}>
            Thử lại
          </button>
        </div>
      ) : null}
      {loading ? <p className="toolbar-hint">Đang tải dự án…</p> : null}

      {filtered.length === 0 && !loading ? (
        <div className="panel">
          <p>{canManage ? "Chưa có dự án. Tạo dự án để nhóm các task lại với nhau." : "Chưa có dự án nào."}</p>
        </div>
      ) : (
        <div className="project-grid">
          {filtered.map((project) => (
            <article
              className="project-card"
              key={project.id}
              onClick={() => router.push(`/projects/detail?id=${project.id}`)}
              role="link"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") router.push(`/projects/detail?id=${project.id}`);
              }}
            >
              <div className="project-card-top">
                <StatusBadge tone={STATUS_TONE[project.status]}>{PROJECT_STATUS_LABEL[project.status]}</StatusBadge>
                {project.taskStats.overdue > 0 ? <StatusBadge tone="red">{project.taskStats.overdue} quá hạn</StatusBadge> : null}
              </div>
              <h2>{project.name}</h2>
              <p>{project.description || "Chưa có mô tả"}</p>
              <div className="project-progress">
                <div className="progress-line">
                  <span style={{ width: `${project.progress}%` }} />
                </div>
                <strong>{project.progress}%</strong>
              </div>
              <footer>
                <Avatar person={project.owner} size="sm" />
                <span>
                  <Icon name="clock" size={13} /> {project.dueLabel} · {project.taskSummary}
                </span>
              </footer>
            </article>
          ))}
        </div>
      )}

      <ProjectFormModal
        open={modalOpen}
        members={members}
        currentUserId={currentUserId}
        onClose={() => setModalOpen(false)}
        onSubmit={(values) => onCreateProject({ ...values, status: undefined })}
      />
    </div>
  );
}
