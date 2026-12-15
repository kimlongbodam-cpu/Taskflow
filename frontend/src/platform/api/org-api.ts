import { apiRequest } from "@/platform/api/api-client";
import type {
  Membership,
  MembershipStatusApi,
  OrganizationInfo,
  OrganizationRole,
  OrgMember,
} from "@/platform/types";

export async function fetchOrganizations() {
  return apiRequest<
    Array<{
      role: Membership["role"];
      organization: Membership["organization"];
    }>
  >("/organizations", { method: "GET" });
}

export async function fetchCurrentOrganization() {
  return apiRequest<OrganizationInfo>("/organization", { method: "GET" });
}

export async function updateCurrentOrganization(body: {
  name?: string;
  timezone?: string;
}) {
  return apiRequest<OrganizationInfo>("/organization", {
    method: "PATCH",
    body,
  });
}

export async function fetchMembers(
  organizationId?: string,
  status?: MembershipStatusApi,
) {
  const qs = status ? `?status=${status}` : "";
  return apiRequest<OrgMember[]>(`/members${qs}`, {
    method: "GET",
    organizationId,
  });
}

export async function inviteMember(body: {
  email: string;
  name: string;
  role?: OrganizationRole;
}) {
  return apiRequest<OrgMember>("/members", {
    method: "POST",
    body,
  });
}

export async function updateMember(
  userId: string,
  body: { role?: OrganizationRole; status?: MembershipStatusApi },
) {
  return apiRequest<OrgMember>(`/members/${userId}`, {
    method: "PATCH",
    body,
  });
}

export interface ApiKeyInfo {
  id: string;
  name: string;
  /** First characters of the key, to recognise it (the key itself is never shown again). */
  prefix: string;
  createdBy: { id: string; name: string } | null;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export async function fetchApiKeys() {
  return apiRequest<ApiKeyInfo[]>("/api-keys", { method: "GET" });
}

/** Creates a key; `key` is returned only in this response. */
export async function createApiKey(name: string) {
  return apiRequest<ApiKeyInfo & { key: string }>("/api-keys", {
    method: "POST",
    body: { name },
  });
}

export async function revokeApiKey(id: string) {
  return apiRequest<unknown>(`/api-keys/${id}`, { method: "DELETE" });
}
