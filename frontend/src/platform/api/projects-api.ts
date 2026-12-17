import { apiRequest, newIdempotencyKey } from "@/platform/api/api-client";
import type {
  ApiMilestone,
  ApiProject,
  CreateProjectInput,
  ProjectHealthApi,
  ProjectStatusApi,
} from "@/platform/types";

export async function listProjects(params?: {
  status?: ProjectStatusApi;
  health?: ProjectHealthApi;
  search?: string;
  limit?: number;
}) {
  const query = new URLSearchParams();
  if (params?.status) query.set("status", params.status);
  if (params?.health) query.set("health", params.health);
  if (params?.search) query.set("search", params.search);
  if (params?.limit) query.set("limit", String(params.limit));
  const qs = query.toString();
  return apiRequest<{ items: ApiProject[]; nextCursor?: string }>(
    `/projects${qs ? `?${qs}` : ""}`,
    { method: "GET" },
  );
}

export async function getProject(projectId: string) {
  return apiRequest<ApiProject>(`/projects/${projectId}`, { method: "GET" });
}

export async function createProjectRequest(input: CreateProjectInput) {
  return apiRequest<ApiProject>("/projects", {
    method: "POST",
    body: input,
    idempotencyKey: newIdempotencyKey(),
  });
}

export async function updateProjectRequest(
  projectId: string,
  body: {
    name?: string;
    description?: string;
    departmentId?: string | null;
    ownerId?: string;
    startAt?: string | null;
    dueAt?: string | null;
    status?: ProjectStatusApi;
    health?: ProjectHealthApi;
    progress?: number;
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

export async function listMilestones(projectId: string) {
  return apiRequest<ApiMilestone[]>(`/projects/${projectId}/milestones`, {
    method: "GET",
  });
}

export async function autoCreateMilestonesRequest(projectId: string) {
  return apiRequest<{
    created: ApiMilestone[];
    linkedTasks: number;
    skippedNoDue: number;
  }>(`/projects/${projectId}/milestones/auto`, { method: "POST" });
}

export async function createMilestoneRequest(
  projectId: string,
  body: { title: string; dueAt: string; position?: number },
) {
  return apiRequest<ApiMilestone>(`/projects/${projectId}/milestones`, {
    method: "POST",
    body,
  });
}
