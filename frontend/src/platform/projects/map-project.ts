import { personFromUser, formatDueLabel } from "@/platform/tasks/map-task";
import type {
  ApiMilestone,
  ApiProject,
  Milestone,
  Project,
  ProjectHealth,
  ProjectHealthApi,
} from "@/platform/types";

export function mapHealthToUi(health: ProjectHealthApi): ProjectHealth {
  switch (health) {
    case "LATE":
    case "RISK":
      return "risk";
    case "ON_TRACK":
    default:
      return "on-track";
  }
}

export function mapApiMilestoneToUi(item: ApiMilestone): Milestone {
  return {
    id: item.id,
    projectId: item.projectId,
    title: item.title,
    dueAt: item.dueAt,
    dueLabel: formatDueLabel(item.dueAt),
    isDone: item.isDone,
    position: item.position,
    taskCount: item.taskCount ?? 0,
    doneTaskCount: item.doneTaskCount ?? 0,
  };
}

export function mapApiProjectToUi(project: ApiProject): Project {
  const health =
    project.status === "DONE"
      ? ("done" as const)
      : mapHealthToUi(project.health);

  const open = project.taskStats?.open ?? 0;
  const total = project.taskStats?.total ?? 0;
  const done = project.taskStats?.done ?? 0;

  return {
    id: project.id,
    name: project.name,
    description: project.description ?? "",
    department: project.department?.name ?? "Chưa gán phòng ban",
    departmentId: project.department?.id,
    progress: project.progress,
    health,
    status: project.status,
    dueAt: project.dueAt ?? "",
    dueLabel: formatDueLabel(project.dueAt),
    taskSummary:
      total === 0
        ? "Chưa có task"
        : `${done}/${total} xong · ${open} đang mở`,
    members: project.owner ? [personFromUser(project.owner)] : [],
    ownerId: project.owner?.id,
    milestones: (project.milestones ?? []).map(mapApiMilestoneToUi),
    followUp:
      health === "risk"
        ? "Cần theo dõi deadline / tiến độ"
        : undefined,
  };
}
