import { apiRequest } from "@/platform/api/api-client";

export interface ProjectReportRow {
  id: string;
  name: string;
  health: string;
  status: string;
  progress: number;
  storedProgress?: number;
  departmentId?: string | null;
  department: string | null;
  owner: string | null;
  dueAt: string | null;
  startAt: string | null;
  tasks: {
    total: number;
    open: number;
    done: number;
    overdue: number;
    onTimeRate: number;
  };
  milestones: {
    total: number;
    done: number;
    overdue: number;
    next: { id: string; title: string; dueAt: string } | null;
  };
  color: string;
}

/** Tiến độ gộp theo phòng ban (dự án thuộc phòng) */
export interface DepartmentProgressRow {
  id: string;
  name: string;
  progress: number;
  avgProjectProgress: number;
  projectCount: number;
  activeProjects: number;
  riskProjects: number;
  tasks: {
    total: number;
    done: number;
    open: number;
    overdue: number;
  };
  milestones: {
    total: number;
    done: number;
  };
  projects: string[];
  color: string;
}

export interface ReportSummary {
  period: { from: string; to: string; label: string };
  scopeNote?: {
    dashboard: string;
    reports: string;
  };
  kpis: {
    totalTasks: number;
    openTasks: number;
    doneTasks: number;
    doneThisWeek: number;
    overdue: number;
    onTimeRate: number;
    projectCount: number;
    activeProjects: number;
    riskProjects: number;
    unassignedOpenTasks?: number;
  };
  byDepartment: Array<{
    name: string;
    value: number;
    total: number;
    done: number;
    color: string;
  }>;
  byAssignee: Array<{
    name: string;
    open: number;
    total: number;
    value: number;
    color: string;
  }>;
  riskTasks: Array<{
    id: string;
    title: string;
    dueAt: string | null;
    status: string;
    priority: string;
    project: string | null;
    assignees: string[];
    overdue: boolean;
  }>;
  projects: Array<{
    id: string;
    name: string;
    health: string;
    progress: number;
    department: string | null;
  }>;
  projectReports?: ProjectReportRow[];
  progressByDepartment?: DepartmentProgressRow[];
}

export interface ReportDraft {
  id: string;
  status: "pending" | "approved" | "rejected" | string;
  title?: string;
  summary?: string;
  bullets?: string[];
  sources?: {
    taskCount?: number;
    projectCount?: number;
    generatedAt?: string;
    model?: string;
  };
  createdAt?: string;
}

export async function fetchReportSummary() {
  return apiRequest<ReportSummary>("/reports/summary", { method: "GET" });
}

export async function fetchLatestReportDraft() {
  return apiRequest<ReportDraft | null>("/reports/draft/latest", {
    method: "GET",
  });
}

export async function generateReportDraft() {
  return apiRequest<{ draft: ReportDraft; summary: ReportSummary }>(
    "/reports/draft",
    { method: "POST" },
  );
}

export async function decideReportDraft(
  draftId: string,
  decision: "approved" | "rejected",
) {
  return apiRequest<{ id: string; status: string; title: string }>(
    "/reports/draft/decide",
    {
      method: "POST",
      body: { draftId, decision },
    },
  );
}
