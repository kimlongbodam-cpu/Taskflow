import { personFromUser } from "@/platform/tasks/map-task";
import type {
  AiTaskDraft,
  ApiChatChannel,
  ApiChatMessage,
  ChatChannel,
  ChatMessage,
  Person,
} from "@/platform/types";

export function mapApiMessageToUi(
  message: ApiChatMessage,
  currentUserId?: string | null,
): ChatMessage {
  const isAi = message.authorType === "AI" || message.authorType === "SYSTEM";
  const author: Person | "ai" = isAi
    ? "ai"
    : message.author
      ? personFromUser(message.author)
      : personFromUser({ id: "unknown", name: "Người dùng" });

  let draft: AiTaskDraft | undefined;
  const raw = message.metadata?.draft;
  if (raw) {
    const assignee = raw.assignee
      ? personFromUser(raw.assignee)
      : personFromUser({ id: "unknown", name: "Chưa gán" });
    draft = {
      id: raw.id,
      title: raw.title,
      priority: raw.priority,
      assignee,
      assigneeId: raw.assigneeId,
      deadline: formatDeadline(raw.deadline),
      reminder: raw.reminder,
      status: raw.status,
      sourceMessageId: raw.sourceMessageId,
    };
  }

  const created = new Date(message.createdAt);
  return {
    id: message.id,
    channelId: message.channelId,
    author,
    body: message.body,
    time: created.toLocaleTimeString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
    }),
    createdAt: message.createdAt,
    mine: Boolean(currentUserId && message.author?.id === currentUserId),
    draft,
  };
}

function formatDeadline(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
  });
}

export function mapApiChannelToUi(
  channel: ApiChatChannel,
  currentUserId?: string | null,
): ChatChannel {
  const peer = channel.peer ? personFromUser(channel.peer) : null;
  const displayName =
    channel.displayName ??
    (channel.type === "DIRECT" && peer
      ? peer.name
      : channel.name);
  return {
    id: channel.id,
    name: channel.name,
    type: channel.type,
    memberCount: channel.memberCount,
    lastMessage: channel.lastMessage
      ? mapApiMessageToUi(channel.lastMessage, currentUserId)
      : null,
    lastReadMessageId: channel.lastReadMessageId,
    displayName,
    peer,
  };
}
