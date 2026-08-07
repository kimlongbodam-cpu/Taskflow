import { apiRequest } from "@/platform/api/api-client";

export interface ApiNotification {
  id: string;
  type: string;
  title: string;
  body: string;
  payload: Record<string, unknown>;
  readAt: string | null;
  createdAt: string;
}

export async function listNotifications(limit = 30) {
  return apiRequest<{ items: ApiNotification[]; unreadCount: number }>(
    `/notifications?limit=${limit}`,
    { method: "GET" },
  );
}

export async function markNotificationRead(notificationId: string) {
  return apiRequest<ApiNotification>(
    `/notifications/${notificationId}/read`,
    { method: "POST" },
  );
}

export async function markAllNotificationsRead() {
  return apiRequest<{ updated: number }>("/notifications/read-all", {
    method: "POST",
  });
}
