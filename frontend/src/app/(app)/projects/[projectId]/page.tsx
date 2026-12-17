"use client";

import { ProjectDetailScreen } from "@/features/projects/project-detail-screen";
import type { ProjectEditInput } from "@/features/projects/project-edit-modal";
import { ApiError } from "@/platform/api/api-client";
import {
  autoCreateMilestonesRequest,
  createMilestoneRequest,
  deleteProjectRequest,
  getProject,
  updateProjectRequest,
} from "@/platform/api/projects-api";
import { apiRequest } from "@/platform/api/api-client";
import { fetchDepartments } from "@/platform/api/org-api";
import { listTasks } from "@/platform/api/tasks-api";
import { useAuth } from "@/platform/auth/auth-provider";
import { mapApiMilestoneToUi, mapApiProjectToUi } from "@/platform/projects/map-project";
import { mapApiTaskToUi } from "@/platform/tasks/map-task";
import type { ApiMilestone, Department, Project, Task } from "@/platform/types";
import { useWorkspace } from "@/shell/workspace-provider";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

export default function ProjectDetailPage() {
  const params = useParams<{ projectId: string }>();
  const projectId = params.projectId;
  const router = useRouter();
  const { organizationId, isAuthenticated, user } = useAuth();
  const {
    openCreateTask,
    openEditTask,
    showToast,
    refreshProjects,
    tasks: workspaceTasks,
  } = useWorkspace();

  const [project, setProject] = useState<Project | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void fetchDepartments()
      .then((res) => setDepartments(res.data))
      .catch(() => setDepartments([]));
  }, []);

  const load = useCallback(async () => {
    if (!projectId || !organizationId || !isAuthenticated) return;
    setLoading(true);
    setError(null);
    try {
      const [projectRes, tasksRes] = await Promise.all([
        getProject(projectId),
        listTasks({ projectId, limit: 100 }),
      ]);
      setProject(mapApiProjectToUi(projectRes.data));
      setTasks(
        tasksRes.data.items.map((item) => mapApiTaskToUi(item, user?.id)),
      );
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : "Không tải được chi tiết dự án";
      setError(message);
    } finally {
      setLoading(false);
    }
  }, [projectId, organizationId, isAuthenticated, user?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  // Reload when any task of this project changes (status, milestone, …) so
  // milestone auto-completion done by the API shows up immediately.
  const relatedTasksKey = workspaceTasks
    .filter((task) => task.projectId === projectId)
    .map((task) => `${task.id}:${task.version}`)
    .join("|");
  useEffect(() => {
    if (!projectId || !relatedTasksKey) return;
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [relatedTasksKey, projectId]);

  async function handleAutoMilestones() {
    if (!projectId) return;
    try {
      const { data } = await autoCreateMilestonesRequest(projectId);
      if (data.linkedTasks === 0) {
        showToast("Không có task nào có hạn chót mà chưa gắn milestone");
        return;
      }
      showToast(
        `Đã gắn ${data.linkedTasks} task` +
          (data.created.length > 0
            ? ` vào ${data.created.length} milestone mới`
            : " vào milestone tuần sẵn có") +
          (data.skippedNoDue > 0
            ? ` (bỏ qua ${data.skippedNoDue} task chưa có hạn chót)`
            : ""),
      );
      await load();
      void refreshProjects();
    } catch (err) {
      const message =
        err instanceof ApiError ? err.message : "Không tạo được milestone";
      showToast(message);
    }
  }

  async function handleCreateMilestone(input: {
    title: string;
    dueAt: string;
  }) {
    if (!projectId) return;
    try {
      const { data } = await createMilestoneRequest(projectId, input);
      const ui = mapApiMilestoneToUi(data);
      setProject((current) =>
        current
          ? {
              ...current,
              milestones: [...(current.milestones ?? []), ui].sort(
                (a, b) => a.position - b.position,
              ),
            }
          : current,
      );
      showToast(`Đã thêm milestone “${ui.title}”`);
      void refreshProjects();
    } catch (err) {
      const message =
        err instanceof ApiError ? err.message : "Không tạo được milestone";
      showToast(message);
      throw err;
    }
  }

  async function handleToggleMilestone(milestoneId: string, done: boolean) {
    try {
      const { data } = await apiRequest<ApiMilestone>(
        `/milestones/${milestoneId}`,
        {
          method: "PATCH",
          body: { done },
        },
      );
      const ui = mapApiMilestoneToUi(data);
      setProject((current) =>
        current
          ? {
              ...current,
              milestones: (current.milestones ?? []).map((item) =>
                item.id === milestoneId ? ui : item,
              ),
            }
          : current,
      );
      showToast(done ? "Đã hoàn thành milestone" : "Đã mở lại milestone");
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : "Không cập nhật được milestone";
      showToast(message);
      throw err;
    }
  }

  async function handleUpdateProject(input: ProjectEditInput) {
    if (!projectId) return;
    try {
      const { data } = await updateProjectRequest(projectId, input);
      setProject(mapApiProjectToUi(data));
      showToast("Đã cập nhật dự án");
      void refreshProjects();
    } catch (err) {
      const message =
        err instanceof ApiError ? err.message : "Không cập nhật được dự án";
      showToast(message);
      throw err;
    }
  }

  async function handleDeleteProject() {
    if (!projectId) return;
    try {
      await deleteProjectRequest(projectId);
      showToast("Đã xóa mềm dự án");
      void refreshProjects();
      router.push("/projects");
    } catch (err) {
      const message =
        err instanceof ApiError ? err.message : "Không xóa được dự án";
      showToast(message);
      throw err;
    }
  }

  return (
    <ProjectDetailScreen
      project={project}
      tasks={tasks}
      departments={departments}
      loading={loading}
      error={error}
      onRefresh={() => {
        void load();
        void refreshProjects();
      }}
      onCreateTask={(id) => openCreateTask(id)}
      onEditTask={openEditTask}
      onCreateMilestone={handleCreateMilestone}
      onAutoMilestones={handleAutoMilestones}
      onToggleMilestone={handleToggleMilestone}
      onUpdateProject={handleUpdateProject}
      onDeleteProject={handleDeleteProject}
      onToast={showToast}
    />
  );
}
