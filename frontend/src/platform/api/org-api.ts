import { apiRequest } from "@/platform/api/api-client";
import type {
  Department,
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

export async function fetchDepartments() {
  return apiRequest<Department[]>("/departments", { method: "GET" });
}

export async function createDepartment(body: {
  name: string;
  managerId?: string;
  parentId?: string;
}) {
  return apiRequest<Department>("/departments", {
    method: "POST",
    body,
  });
}

export async function updateDepartment(
  departmentId: string,
  body: {
    name?: string;
    managerId?: string | null;
    parentId?: string | null;
  },
) {
  return apiRequest<Department>(`/departments/${departmentId}`, {
    method: "PATCH",
    body,
  });
}

export async function deleteDepartment(departmentId: string) {
  return apiRequest<{ id: string; deleted: boolean }>(
    `/departments/${departmentId}`,
    { method: "DELETE" },
  );
}
