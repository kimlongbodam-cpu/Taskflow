import { apiRequest } from "@/platform/api/api-client";
import type {
  ApiProject,
  CreateProjectInput,
  ProjectStatusApi,
} from "@/platform/types";

export async function listProjects(params?: {
  status?: ProjectStatusApi;
  search?: string;
  limit?: number;
}) {
  const query = new URLSearchParams();
  if (params?.status) query.set("status", params.status);
  if (params?.search) query.set("search", params.search);
  if (params?.limit) query.set("limit", String(params.limit));
  const qs = query.toString();
  return apiRequest<{ items: ApiProject[] }>(
    `/projects${qs ? `?${qs}` : ""}`,
    { method: "GET" },
  );
}

export async function getProject(projectId: string) {
  return apiRequest<ApiProject>(`/projects/${projectId}`, { method: "GET" });
}

export async function createProjectRequest(input: CreateProjectInput) {
  return apiRequest<ApiProject>("/projects", { method: "POST", body: input });
}

export async function updateProjectRequest(
  projectId: string,
  body: {
    name?: string;
    description?: string | null;
    ownerId?: string;
    dueAt?: string | null;
    status?: ProjectStatusApi;
  },
) {
  return apiRequest<ApiProject>(`/projects/${projectId}`, {
    method: "PATCH",
    body,
  });
}

export async function deleteProjectRequest(projectId: string) {
  return apiRequest<{ id: string; deleted: boolean }>(
    `/projects/${projectId}`,
    { method: "DELETE" },
  );
}
