import { apiRequest } from "@/platform/api/api-client";
import { readSession } from "@/platform/auth/session";
import type {
  TaskAttachment,
  TaskChecklistItem,
  TaskComment,
  TaskLabel,
} from "@/platform/types";

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000/api/v1";

export async function listLabels() {
  return apiRequest<TaskLabel[]>("/tasks/meta/labels", { method: "GET" });
}

export async function createLabel(body: { name: string; color?: string }) {
  return apiRequest<TaskLabel>("/tasks/meta/labels", {
    method: "POST",
    body,
  });
}

export async function setTaskLabels(taskId: string, labelIds: string[]) {
  return apiRequest<TaskLabel[]>(`/tasks/${taskId}/labels`, {
    method: "POST",
    body: { labelIds },
  });
}

export async function addChecklistItem(taskId: string, title: string) {
  return apiRequest<TaskChecklistItem>(`/tasks/${taskId}/checklist`, {
    method: "POST",
    body: { title },
  });
}

export async function updateChecklistItem(
  taskId: string,
  itemId: string,
  body: { title?: string; isDone?: boolean },
) {
  return apiRequest<TaskChecklistItem>(
    `/tasks/${taskId}/checklist/${itemId}`,
    { method: "PATCH", body },
  );
}

export async function deleteChecklistItem(taskId: string, itemId: string) {
  return apiRequest<{ id: string; deleted: boolean }>(
    `/tasks/${taskId}/checklist/${itemId}`,
    { method: "DELETE" },
  );
}

export async function listComments(taskId: string) {
  return apiRequest<TaskComment[]>(`/tasks/${taskId}/comments`, {
    method: "GET",
  });
}

export async function addComment(taskId: string, body: string) {
  return apiRequest<TaskComment>(`/tasks/${taskId}/comments`, {
    method: "POST",
    body: { body },
  });
}

export async function listAttachments(taskId: string) {
  return apiRequest<TaskAttachment[]>(`/tasks/${taskId}/attachments`, {
    method: "GET",
  });
}

export async function uploadAttachment(taskId: string, file: File) {
  const session = readSession();
  const form = new FormData();
  form.append("file", file);
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (session.accessToken) {
    headers.Authorization = `Bearer ${session.accessToken}`;
  }
  if (session.organizationId) {
    headers["X-Organization-Id"] = session.organizationId;
  }
  const res = await fetch(`${API_BASE}/tasks/${taskId}/attachments`, {
    method: "POST",
    headers,
    body: form,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => null);
    throw new Error(err?.error?.message ?? "Upload thất bại");
  }
  const json = (await res.json()) as { data: TaskAttachment };
  return json.data;
}

export async function addLinkAttachment(
  taskId: string,
  body: { url: string; label?: string },
) {
  return apiRequest<TaskAttachment>(`/tasks/${taskId}/attachments/link`, {
    method: "POST",
    body,
  });
}

export async function deleteAttachment(taskId: string, attachmentId: string) {
  return apiRequest<{ id: string; deleted: boolean }>(
    `/tasks/${taskId}/attachments/${attachmentId}`,
    { method: "DELETE" },
  );
}

export function attachmentDownloadUrl(attachmentId: string) {
  return `${API_BASE}/tasks/attachments/${attachmentId}/download`;
}
