"use client";

import { ProjectModal } from "@/features/projects/project-modal";
import type {
  CreateProjectInput,
  Department,
  Person,
  Project,
} from "@/platform/types";
import { Icon } from "@/shared/components/icon";
import {
  AvatarStack,
  PageHeading,
  StatusBadge,
} from "@/shared/components/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

interface ProjectsScreenProps {
  projects: Project[];
  loading?: boolean;
  error?: string | null;
  members: Person[];
  departments: Department[];
  onRefresh?: () => void;
  onCreateProject: (input: CreateProjectInput) => Promise<void>;
  onCreateTask: (projectId?: string) => void;
  onToast: (message: string) => void;
}

const healthCopy = {
  "on-track": { label: "Đúng tiến độ", tone: "green" as const },
  risk: { label: "Rủi ro", tone: "amber" as const },
  done: { label: "Hoàn thành", tone: "green" as const },
};

export function ProjectsScreen({
  projects,
  loading,
  error,
  members,
  departments,
  onRefresh,
  onCreateProject,
  onCreateTask,
  onToast,
}: ProjectsScreenProps) {
  const router = useRouter();
  const [filter, setFilter] = useState<"all" | Project["health"]>("all");
  const [departmentFilter, setDepartmentFilter] = useState<string>("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    return projects.filter((project) => {
      const healthOk = filter === "all" || project.health === filter;
      const deptOk =
        departmentFilter === "all" ||
        (departmentFilter === "none" && !project.departmentId) ||
        project.departmentId === departmentFilter;
      return healthOk && deptOk;
    });
  }, [projects, filter, departmentFilter]);

  const selected =
    projects.find((project) => project.id === selectedId) ?? projects[0];

  const milestones = useMemo(
    () => selected?.milestones ?? [],
    [selected],
  );

  function openDetail(projectId: string) {
    router.push(`/projects/${projectId}`);
  }

  return (
    <div className="screen-stack">
      <PageHeading
        title="Dự án"
        subtitle={`${projects.length} dự án · ${projects.filter((project) => project.health === "risk").length} dự án cần theo dõi`}
      >
        <div className="view-switcher">
          {(
            [
              ["all", "Tất cả"],
              ["on-track", "Đang chạy"],
              ["risk", "Rủi ro"],
              ["done", "Hoàn thành"],
            ] as const
          ).map(([value, label]) => (
            <button
              type="button"
              className={filter === value ? "active" : ""}
              key={value}
              onClick={() => setFilter(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="select-control">
          <Icon name="filter" size={15} />
          <select
            value={departmentFilter}
            onChange={(event) => setDepartmentFilter(event.target.value)}
          >
            <option value="all">Mọi phòng ban</option>
            <option value="none">Chưa gán PB</option>
            {departments.map((dept) => (
              <option key={dept.id} value={dept.id}>
                {dept.name}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="button button-primary"
          onClick={() => setModalOpen(true)}
        >
          <Icon name="plus" size={16} /> Tạo dự án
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
              Thử lại
            </button>
          ) : null}
        </div>
      ) : null}

      {loading ? <p className="toolbar-hint">Đang tải dự án…</p> : null}

      {filtered.length === 0 && !loading ? (
        <div className="panel empty-panel">
          <p>Chưa có dự án. Tạo dự án đầu tiên để gắn task và milestone.</p>
        </div>
      ) : (
        <div className="project-grid">
          {filtered.map((project) => {
            const health = healthCopy[project.health];
            const active = selected?.id === project.id;
            return (
              <article
                className={`project-card project-${project.health}${active ? " selected" : ""}`}
                key={project.id}
                onClick={() => openDetail(project.id)}
                role="link"
                tabIndex={0}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    openDetail(project.id);
                  }
                }}
              >
                <div className="project-card-top">
                  <StatusBadge tone="blue">{project.department}</StatusBadge>
                  <StatusBadge tone={health.tone}>{health.label}</StatusBadge>
                </div>
                <h2>{project.name}</h2>
                <p>{project.description || "Chưa có mô tả"}</p>
                <div className="project-progress">
                  <div className="progress-line">
                    <span style={{ width: `${project.progress}%` }} />
                  </div>
                  <strong>{project.progress}%</strong>
                </div>
                {project.followUp ? (
                  <button
                    type="button"
                    className="project-follow-up"
                    onClick={(event) => {
                      event.stopPropagation();
                      onToast(project.followUp ?? "");
                    }}
                  >
                    <Icon name="sparkles" size={14} />
                    {project.followUp}
                  </button>
                ) : null}
                <footer>
                  <AvatarStack people={project.members} />
                  <span>
                    <Icon name="clock" size={13} /> {project.dueLabel} ·{" "}
                    {project.taskSummary}
                  </span>
                </footer>
                <div className="project-card-actions">
                  <button
                    type="button"
                    className="text-button"
                    onClick={(event) => {
                      event.stopPropagation();
                      openDetail(project.id);
                    }}
                  >
                    Xem task & tiến độ <Icon name="arrow" size={14} />
                  </button>
                  <button
                    type="button"
                    className="text-button"
                    onClick={(event) => {
                      event.stopPropagation();
                      setSelectedId(project.id);
                    }}
                  >
                    Milestone
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {selected ? (
        <section className="panel milestone-preview">
          <header className="section-header panel-header">
            <div className="section-title">
              <h2>Milestone · {selected.name}</h2>
            </div>
            <StatusBadge
              tone={
                selected.health === "risk"
                  ? "amber"
                  : selected.health === "done"
                    ? "green"
                    : "blue"
              }
            >
              {healthCopy[selected.health].label}
            </StatusBadge>
          </header>
          {milestones.length === 0 ? (
            <p className="field-hint">
              Chưa có milestone. API đã sẵn sàng — có thể bổ sung form sau.
            </p>
          ) : (
            <div className="milestone-track">
              {milestones.map((item) => (
                <div
                  className={`milestone${item.isDone ? " done" : ""}`}
                  key={item.id}
                >
                  <span className="milestone-dot" />
                  <strong>{item.title}</strong>
                  <small>
                    {item.isDone ? "Xong · " : ""}
                    {item.dueLabel}
                  </small>
                </div>
              ))}
            </div>
          )}
          <div className="milestone-actions">
            <Link
              href={`/projects/${selected.id}`}
              className="button button-primary"
            >
              Mở chi tiết dự án
            </Link>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => onCreateTask(selected.id)}
            >
              <Icon name="plus" size={15} /> Thêm task
            </button>
            <button
              type="button"
              className="button button-ai"
              onClick={() =>
                onToast("Đánh giá theo dõi sẽ nối module reminder")
              }
            >
              <Icon name="sparkles" size={15} /> Đánh giá theo dõi
            </button>
          </div>
        </section>
      ) : null}

      <ProjectModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onCreate={onCreateProject}
        members={members}
        departments={departments}
      />
    </div>
  );
}
