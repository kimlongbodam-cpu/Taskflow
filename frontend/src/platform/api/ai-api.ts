import { apiRequest } from "@/platform/api/api-client";

export interface AiCenterLog {
  id: string;
  kind: "reminder" | "audit";
  action: string;
  channel: string;
  time: string;
  status: "sent" | "scheduled" | "failed" | "pending";
  meta?: Record<string, unknown>;
}

export interface AiCenterOverview {
  capabilities: {
    deadlineWatch: {
      enabled: boolean;
      watching: number;
      overdue: number;
      dueSoon: number;
    };
    reminders: {
      enabled: boolean;
      scheduled: number;
      sentThisWeek: number;
      failed: number;
    };
    chatTaskDraft: {
      enabled: boolean;
      createdThisWeek: number;
    };
    reportDraft: {
      enabled: boolean;
      createdThisWeek: number;
    };
  };
  policy: {
    personalizeReminder: boolean;
    ruleFallback: boolean;
    readAiCommands: boolean;
    requireDraftApproval: boolean;
  };
  logs: AiCenterLog[];
  generatedAt: string;
}

export async function fetchAiCenter() {
  return apiRequest<AiCenterOverview>("/ai/center", { method: "GET" });
}
