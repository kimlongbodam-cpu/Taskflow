"use client";

import { ProjectDetailScreen } from "@/features/projects/project-detail-screen";
import { useAuth } from "@/platform/auth/auth-provider";
import { useWorkspace } from "@/shell/workspace-provider";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMemo } from "react";

export default function ProjectDetailPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const router = useRouter();
  const { role } = useAuth();
  const { projects, projectsLoading, tasks, members, openCreateTask, openEditTask, updateProject, deleteProject } = useWorkspace();

  const project = projects.find((p) => p.id === projectId);
  const projectTasks = useMemo(() => tasks.filter((t) => t.projectId === projectId), [tasks, projectId]);

  if (!project) {
    return (
      <div className="screen-stack">
        <div className="panel">
          <p>{projectsLoading ? "Đang tải dự án…" : "Dự án không tồn tại hoặc đã bị xóa."}</p>
          {!projectsLoading ? <Link href="/projects">← Về danh sách dự án</Link> : null}
        </div>
      </div>
    );
  }

  return (
    <ProjectDetailScreen
      project={project}
      tasks={projectTasks}
      members={members}
      canManage={role === "ADMIN" || role === "MANAGER"}
      onCreateTask={() => openCreateTask(project.id)}
      onOpenTask={openEditTask}
      onUpdate={(values) =>
        updateProject(project.id, {
          name: values.name,
          description: values.description || null,
          ownerId: values.ownerId,
          dueAt: values.dueAt ?? null,
          status: values.status,
        })
      }
      onDelete={async () => {
        await deleteProject(project.id);
        router.push("/projects");
      }}
    />
  );
}
