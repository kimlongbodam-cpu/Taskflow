import { apiRequest, newIdempotencyKey } from "@/platform/api/api-client";
import type {
  ApiTask,
  ApiTaskStatus,
  CreateTaskInput,
  Priority,
} from "@/platform/types";

export async function listTasks(params?: {
  status?: ApiTaskStatus;
  projectId?: string;
  search?: string;
  limit?: number;
}) {
  const query = new URLSearchParams();
  if (params?.status) query.set("status", params.status);
  if (params?.projectId) query.set("projectId", params.projectId);
  if (params?.search) query.set("search", params.search);
  if (params?.limit) query.set("limit", String(params.limit));
  const qs = query.toString();
  return apiRequest<{ items: ApiTask[]; nextCursor?: string }>(
    `/tasks${qs ? `?${qs}` : ""}`,
    { method: "GET" },
  );
}

export async function getTaskRequest(taskId: string) {
  return apiRequest<ApiTask>(`/tasks/${taskId}`, { method: "GET" });
}

export async function createTaskRequest(input: CreateTaskInput) {
  return apiRequest<ApiTask>("/tasks", {
    method: "POST",
    body: input,
    idempotencyKey: newIdempotencyKey(),
  });
}

export async function updateTaskRequest(
  taskId: string,
  body: {
    version: number;
    status?: ApiTaskStatus;
    title?: string;
    description?: string;
    priority?: Priority;
    progress?: number;
    dueAt?: string;
    /** null clears project assignment */
    projectId?: string | null;
    /** null detaches the milestone */
    milestoneId?: string | null;
    /** Let the API pick the milestone from the deadline */
    autoMilestone?: boolean;
    assigneeIds?: string[];
  },
) {
  return apiRequest<ApiTask>(`/tasks/${taskId}`, {
    method: "PATCH",
    body,
  });
}

export type UpdateTaskInput = Parameters<typeof updateTaskRequest>[1];

export async function deleteTaskRequest(taskId: string) {
  return apiRequest<{ id: string; deleted: boolean }>(`/tasks/${taskId}`, {
    method: "DELETE",
  });
}
