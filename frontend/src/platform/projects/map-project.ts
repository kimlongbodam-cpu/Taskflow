import { formatDueLabel, personFromUser } from "@/platform/tasks/map-task";
import type { ApiProject, Project } from "@/platform/types";

export function mapApiProjectToUi(project: ApiProject): Project {
  const { total, done, open, overdue } = project.taskStats;
  const parts = [`${done}/${total} xong`];
  if (open) parts.push(`${open} đang mở`);
  if (overdue) parts.push(`${overdue} quá hạn`);
  return {
    id: project.id,
    name: project.name,
    description: project.description ?? "",
    progress: project.progress,
    status: project.status,
    dueAt: project.dueAt ?? undefined,
    dueLabel: formatDueLabel(project.dueAt),
    taskSummary: total === 0 ? "Chưa có task" : parts.join(" · "),
    taskStats: project.taskStats,
    owner: personFromUser(project.owner),
  };
}

export const PROJECT_STATUS_LABEL: Record<Project["status"], string> = {
  ACTIVE: "Đang chạy",
  PAUSED: "Tạm dừng",
  DONE: "Hoàn thành",
};
