import type {
  ApiTask,
  ApiTaskStatus,
  Person,
  Task,
  TaskStatus,
} from "@/platform/types";

const AVATAR_COLORS = [
  "#4a6b22",
  "#af3017",
  "#723263",
  "#a65b00",
  "#2e6f3e",
  "#8e4a7c",
  "#44493c",
];

export function initialsFromName(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[parts.length - 1][0] ?? ""}`.toUpperCase();
}

export function colorFromId(id: string) {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash + id.charCodeAt(i) * (i + 1)) % AVATAR_COLORS.length;
  }
  return AVATAR_COLORS[hash] ?? AVATAR_COLORS[0];
}

export function personFromUser(user: {
  id: string;
  name: string;
  email?: string;
  avatar?: string | null;
  role?: string;
}): Person {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    initials: initialsFromName(user.name),
    color: colorFromId(user.id),
  };
}

export function toUiStatus(status: ApiTaskStatus): TaskStatus {
  return status.toLowerCase() as TaskStatus;
}

export function toApiStatus(status: TaskStatus): ApiTaskStatus {
  return status.toUpperCase() as ApiTaskStatus;
}

export function formatDueLabel(dueAt: string | null | undefined) {
  if (!dueAt) return "—";
  const date = new Date(dueAt);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
  });
}

export function mapApiTaskToUi(
  task: ApiTask,
  currentUserId?: string | null,
): Task {
  const comments = task.comments ?? [];
  const mentionedUserIds =
    task.mentionedUserIds ??
    Array.from(
      new Set(comments.flatMap((c) => c.mentionedUserIds ?? [])),
    );
  const commentCount = task.commentCount ?? comments.length;
  const attachmentCount =
    task.attachmentCount ?? (task.attachments ?? []).length;
  const checklist = (task.checklist ?? []).map((c) => ({
    id: c.id,
    title: c.title,
    isDone: c.isDone,
    position: c.position,
  }));

  return {
    id: task.id,
    code: task.id.slice(0, 8).toUpperCase(),
    title: task.title,
    status: toUiStatus(task.status),
    priority: task.priority,
    progress: task.progress,
    dueAt: task.dueAt ?? "",
    dueLabel: formatDueLabel(task.dueAt),
    project: task.project?.name,
    projectId: task.project?.id,
    milestone: task.milestone?.title,
    milestoneId: task.milestone?.id,
    assignees: task.assignees.map((assignee) => personFromUser(assignee)),
    version: task.version,
    description: task.description,
    reminder: Boolean(task.dueAt),
    checklist,
    labels: task.labels ?? [],
    comments,
    attachments: task.attachments ?? [],
    commentCount,
    attachmentCount,
    checklistDone:
      task.checklistDone ?? checklist.filter((c) => c.isDone).length,
    checklistTotal: task.checklistTotal ?? checklist.length,
    lastComment: task.lastComment ?? null,
    mentionedUserIds,
    mentionedMe: Boolean(
      currentUserId && mentionedUserIds.includes(currentUserId),
    ),
  };
}
