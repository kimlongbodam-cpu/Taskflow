import { apiRequest } from "@/platform/api/api-client";
import { readSession } from "@/platform/auth/session";
import type {
  ProjectResults,
  TaskAttachment,
  TaskResult,
  TaskResultLink,
  TaskResultMetric,
} from "@/platform/types";

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000/api/v1";

export interface TaskResultInput {
  note?: string;
  links?: Array<Pick<TaskResultLink, "url"> & { label?: string }>;
  metrics?: Array<Pick<TaskResultMetric, "name" | "value"> & { unit?: string }>;
}

export function listTaskResults(taskId: string) {
  return apiRequest<TaskResult[]>(`/tasks/${taskId}/results`, { method: "GET" });
}

export function createTaskResult(taskId: string, body: TaskResultInput) {
  return apiRequest<TaskResult>(`/tasks/${taskId}/results`, { method: "POST", body });
}

export function updateTaskResult(taskId: string, resultId: string, body: TaskResultInput) {
  return apiRequest<TaskResult>(`/tasks/${taskId}/results/${resultId}`, { method: "PATCH", body });
}

export function deleteTaskResult(taskId: string, resultId: string) {
  return apiRequest<{ id: string; deleted: boolean }>(`/tasks/${taskId}/results/${resultId}`, {
    method: "DELETE",
  });
}

export function listProjectResults(projectId: string) {
  return apiRequest<ProjectResults>(`/projects/${projectId}/results`, { method: "GET" });
}

export async function uploadResultFile(taskId: string, resultId: string, file: File) {
  const session = readSession();
  const form = new FormData();
  form.append("file", file);
  const headers: Record<string, string> = { Accept: "application/json" };
  if (session.accessToken) headers.Authorization = `Bearer ${session.accessToken}`;
  if (session.organizationId) headers["X-Organization-Id"] = session.organizationId;
  const res = await fetch(`${API_BASE}/tasks/${taskId}/results/${resultId}/files`, {
    method: "POST",
    headers,
    body: form,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => null);
    throw new Error(err?.error?.message ?? `Không tải lên được ${file.name}`);
  }
  return ((await res.json()) as { data: TaskAttachment }).data;
}

/** Download an attachment with auth headers and save it under its original name. */
export async function downloadAttachmentFile(att: Pick<TaskAttachment, "id" | "fileName">) {
  const session = readSession();
  const res = await fetch(`${API_BASE}/tasks/attachments/${att.id}/download`, {
    headers: {
      Authorization: session.accessToken ? `Bearer ${session.accessToken}` : "",
      "X-Organization-Id": session.organizationId ?? "",
    },
  });
  if (!res.ok) throw new Error("Tải file thất bại");
  const blob = await res.blob();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = att.fileName;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** Fired on window after a result is saved or deleted so other views (project roll-up) can refresh. */
export const RESULTS_CHANGED_EVENT = "taskflow:results-changed";

export function notifyResultsChanged() {
  window.dispatchEvent(new Event(RESULTS_CHANGED_EVENT));
}

export function formatMetricValue(value: number) {
  return new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(value);
}
