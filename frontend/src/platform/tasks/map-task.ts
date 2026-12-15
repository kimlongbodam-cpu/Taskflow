import type {
  ApiTask,
  ApiTaskStatus,
  DueState,
  Person,
  Task,
  TaskStatus,
} from "@/platform/types";

const AVATAR_COLORS = [
  "#0ea5e9",
  "#ec4899",
  "#f59e0b",
  "#10b981",
  "#8b5cf6",
  "#ef4444",
  "#4f46e5",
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
  const day = date.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
  });
  const hasTime = date.getHours() !== 23 || date.getMinutes() !== 59;
  return hasTime
    ? `${day} ${date.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}`
    : day;
}

function endOfDay(date: Date) {
  const d = new Date(date);
  d.setHours(23, 59, 59, 999);
  return d;
}

/** Classifies a deadline relative to now (local time). */
export function dueStateOf(
  dueAt: string | null | undefined,
  status: TaskStatus,
  now = new Date(),
): DueState {
  if (status === "done") return "done";
  if (!dueAt) return "none";
  const due = new Date(dueAt);
  if (Number.isNaN(due.getTime())) return "none";
  if (due < now) return "overdue";
  if (due <= endOfDay(now)) return "today";
  const weekEnd = endOfDay(now);
  weekEnd.setDate(weekEnd.getDate() + 7);
  return due <= weekEnd ? "week" : "later";
}

export const STATUS_LABEL: Record<TaskStatus, string> = {
  new: "Cần làm",
  doing: "Đang làm",
  review: "Chờ duyệt",
  done: "Hoàn thành",
};

export const STATUS_ORDER: TaskStatus[] = ["new", "doing", "review", "done"];

export const PRIORITY_LABEL: Record<Task["priority"], string> = {
  P1: "Khẩn cấp",
  P2: "Cao",
  P3: "Bình thường",
  P4: "Thấp",
};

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
    code: `#${task.number}`,
    title: task.title,
    status: toUiStatus(task.status),
    priority: task.priority,
    progress: task.progress,
    dueAt: task.dueAt ?? "",
    dueLabel: formatDueLabel(task.dueAt),
    dueState: dueStateOf(task.dueAt, toUiStatus(task.status)),
    creatorId: task.creator.id,
    completedAt: task.completedAt ?? null,
    project: task.project?.name,
    projectId: task.project?.id,
    assignees: task.assignees.map((assignee) => personFromUser(assignee)),
    version: task.version,
    description: task.description,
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
