import { apiRequest } from "@/platform/api/api-client";
import type { ApiChatChannel, ApiChatMessage } from "@/platform/types";

export async function listChannels() {
  return apiRequest<ApiChatChannel[]>("/channels", { method: "GET" });
}

export async function createChannel(body: {
  name: string;
  memberIds?: string[];
}) {
  return apiRequest<ApiChatChannel>("/channels", {
    method: "POST",
    body,
  });
}

/** Open or reuse a 1-1 DIRECT chat with another member. */
export async function createDirect(userId: string) {
  return apiRequest<ApiChatChannel>("/channels/direct", {
    method: "POST",
    body: { userId },
  });
}

export async function getChannel(channelId: string) {
  return apiRequest<{
    id: string;
    name: string;
    type: string;
    memberCount: number;
    displayName?: string;
    peer?: {
      id: string;
      name: string;
      email: string;
      avatar: string | null;
    } | null;
    members: Array<{
      id: string;
      name: string;
      email: string;
      avatar: string | null;
    }>;
  }>(`/channels/${channelId}`, { method: "GET" });
}

export async function listMessages(
  channelId: string,
  params?: { limit?: number; cursor?: string },
) {
  const query = new URLSearchParams();
  if (params?.limit) query.set("limit", String(params.limit));
  if (params?.cursor) query.set("cursor", params.cursor);
  const qs = query.toString();
  return apiRequest<{ items: ApiChatMessage[]; nextCursor?: string }>(
    `/channels/${channelId}/messages${qs ? `?${qs}` : ""}`,
    { method: "GET" },
  );
}

export async function sendMessage(channelId: string, body: string) {
  return apiRequest<{ messages: ApiChatMessage[] }>(
    `/channels/${channelId}/messages`,
    {
      method: "POST",
      body: { body },
    },
  );
}
