"use client";

import {
  createChannel,
  createDirect,
  getChannel,
  listChannels,
  listMessages,
  sendMessage as sendMessageApi,
} from "@/platform/api/chat-api";
import { formatApiError, logApiError } from "@/platform/api/format-api-error";
import { mapApiChannelToUi, mapApiMessageToUi } from "@/platform/chat/map-chat";
import {
  joinChannel,
  leaveChannel,
  onRealtimeEvent,
} from "@/platform/realtime/socket";
import { personFromUser } from "@/platform/tasks/map-task";
import type {
  AiTaskDraft,
  ApiChatChannel,
  ApiChatMessage,
  ChatChannel,
  ChatMessage,
  Person,
} from "@/platform/types";
import { Icon } from "@/shared/components/icon";
import {
  AiAvatar,
  Avatar,
  AvatarStack,
  PriorityBadge,
  StatusBadge,
} from "@/shared/components/ui";
import { CreateChannelModal } from "@/features/chat/create-channel-modal";
import { CreateDirectModal } from "@/features/chat/create-direct-modal";
import { useWorkspace } from "@/shell/workspace-provider";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

interface ChatScreenProps {
  currentUserId?: string | null;
  onTaskApproved: (draft: AiTaskDraft) => void | Promise<void>;
  onToast: (message: string) => void;
}

export function ChatScreen({
  currentUserId,
  onTaskApproved,
  onToast,
}: ChatScreenProps) {
  const { members } = useWorkspace();
  const [channels, setChannels] = useState<ChatChannel[]>([]);
  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  const [channelMembers, setChannelMembers] = useState<Person[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [value, setValue] = useState("");
  const [loadingChannels, setLoadingChannels] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [query, setQuery] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [directOpen, setDirectOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const activeChannel = useMemo(
    () => channels.find((c) => c.id === activeChannelId) ?? null,
    [channels, activeChannelId],
  );

  const filteredChannels = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("vi");
    if (!q) return channels;
    return channels.filter((c) => {
      const label = (c.displayName ?? c.name).toLocaleLowerCase("vi");
      return label.includes(q) || c.name.toLocaleLowerCase("vi").includes(q);
    });
  }, [channels, query]);

  const directChannels = useMemo(
    () => filteredChannels.filter((c) => c.type === "DIRECT"),
    [filteredChannels],
  );
  const groupChannels = useMemo(
    () => filteredChannels.filter((c) => c.type !== "DIRECT"),
    [filteredChannels],
  );

  const activeTitle =
    activeChannel?.displayName ?? activeChannel?.name ?? "Chọn kênh";
  const isDirect = activeChannel?.type === "DIRECT";

  const loadChannels = useCallback(async () => {
    setLoadingChannels(true);
    try {
      const { data } = await listChannels();
      const mapped = data.map((item) =>
        mapApiChannelToUi(item, currentUserId),
      );
      setChannels(mapped);
      setActiveChannelId((current) => current ?? mapped[0]?.id ?? null);
    } catch (error) {
      logApiError(error, "loadChannels");
      onToast(formatApiError(error, "Không tải được danh sách kênh"));
    } finally {
      setLoadingChannels(false);
    }
  }, [currentUserId, onToast]);

  const loadMessages = useCallback(
    async (channelId: string, opts?: { silent?: boolean }) => {
      if (!opts?.silent) setLoadingMessages(true);
      try {
        const [messagesRes, channelRes] = await Promise.all([
          listMessages(channelId, { limit: 100 }),
          getChannel(channelId),
        ]);
        setMessages(
          messagesRes.data.items.map((item) =>
            mapApiMessageToUi(item, currentUserId),
          ),
        );
        setChannelMembers(
          channelRes.data.members.map((member) => personFromUser(member)),
        );
      } catch (error) {
        if (!opts?.silent) {
          logApiError(error, "loadMessages");
          onToast(formatApiError(error, "Không tải được tin nhắn"));
        }
      } finally {
        if (!opts?.silent) setLoadingMessages(false);
      }
    },
    [currentUserId, onToast],
  );

  useEffect(() => {
    void loadChannels();
  }, [loadChannels]);

  useEffect(() => {
    if (!activeChannelId) return;
    void loadMessages(activeChannelId);
    joinChannel(activeChannelId);
    return () => {
      leaveChannel(activeChannelId);
    };
  }, [activeChannelId, loadMessages]);

  // Realtime: new channel created (e.g. invited to a group)
  useEffect(() => {
    const off = onRealtimeEvent<ApiChatChannel>("channel.created", (payload) => {
      const channel = payload.data;
      if (!channel?.id) return;
      const mapped = mapApiChannelToUi(channel, currentUserId);
      setChannels((current) => {
        if (current.some((item) => item.id === mapped.id)) return current;
        return [mapped, ...current];
      });
    });
    return off;
  }, [currentUserId]);

  // Realtime new messages (+ short polling fallback if socket drops)
  useEffect(() => {
    if (!activeChannelId) return;

    const off = onRealtimeEvent<ApiChatMessage>(
      "message.created",
      (payload) => {
        const msg = payload.data;
        if (!msg || msg.channelId !== activeChannelId) return;
        const mapped = mapApiMessageToUi(msg, currentUserId);
        setMessages((current) => {
          if (current.some((item) => item.id === mapped.id)) return current;
          return [...current, mapped];
        });
        void loadChannels();
      },
    );

    // Fallback: if socket fails, still refresh every 8s so chat is usable.
    const poll = window.setInterval(() => {
      void loadMessages(activeChannelId, { silent: true });
    }, 8000);

    return () => {
      off();
      window.clearInterval(poll);
    };
  }, [activeChannelId, currentUserId, loadChannels, loadMessages]);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages]);

  function upsertChannel(mapped: ChatChannel) {
    setChannels((current) => {
      if (current.some((item) => item.id === mapped.id)) {
        return current.map((item) =>
          item.id === mapped.id ? { ...item, ...mapped } : item,
        );
      }
      return [mapped, ...current];
    });
    setActiveChannelId(mapped.id);
  }

  async function handleCreateChannel(input: {
    name: string;
    memberIds: string[];
  }) {
    try {
      const { data } = await createChannel({
        name: input.name,
        memberIds: input.memberIds,
      });
      const mapped = mapApiChannelToUi(data, currentUserId);
      upsertChannel(mapped);
      onToast(`Đã tạo nhóm #${mapped.displayName ?? mapped.name}`);
    } catch (error) {
      logApiError(error, "createChannel");
      onToast(formatApiError(error, "Không tạo được nhóm chat"));
      throw error;
    }
  }

  async function handleCreateDirect(userId: string) {
    try {
      const { data } = await createDirect(userId);
      const mapped = mapApiChannelToUi(data, currentUserId);
      upsertChannel(mapped);
      onToast(
        `Đã mở chat với ${mapped.displayName ?? mapped.peer?.name ?? "thành viên"}`,
      );
    } catch (error) {
      logApiError(error, "createDirect");
      onToast(formatApiError(error, "Không mở được chat 1-1"));
      throw error;
    }
  }

  async function handleSend() {
    const text = value.trim();
    if (!text || !activeChannelId || sending) return;
    setSending(true);
    try {
      const { data } = await sendMessageApi(activeChannelId, text);
      const mapped = data.messages.map((item) =>
        mapApiMessageToUi(item, currentUserId),
      );
      setMessages((current) => {
        const ids = new Set(current.map((m) => m.id));
        const next = [...current];
        for (const msg of mapped) {
          if (!ids.has(msg.id)) next.push(msg);
        }
        return next;
      });
      setValue("");
      void loadChannels();
    } catch (error) {
      logApiError(error, "sendMessage");
      onToast(formatApiError(error, "Không gửi được tin nhắn"));
    } finally {
      setSending(false);
    }
  }

  function updateDraft(draftId: string, status: AiTaskDraft["status"]) {
    setMessages((current) =>
      current.map((message) =>
        message.draft?.id === draftId
          ? { ...message, draft: { ...message.draft, status } }
          : message,
      ),
    );
  }

  return (
    <div className="chat-layout">
      <aside className="channel-sidebar">
        <label className="channel-search">
          <Icon name="search" size={14} />
          <input
            placeholder="Tìm cuộc trò chuyện"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <div className="channel-list">
          <div className="channel-list-header">
            <span className="channel-label">Tin nhắn</span>
            <button
              type="button"
              className="channel-create-btn"
              onClick={() => setDirectOpen(true)}
              title="Chat 1-1"
              aria-label="Chat 1-1"
            >
              <Icon name="chat" size={14} />
            </button>
          </div>
          {loadingChannels ? (
            <p className="field-hint" style={{ padding: "8px 12px" }}>
              Đang tải…
            </p>
          ) : directChannels.length === 0 ? (
            <p className="field-hint" style={{ padding: "8px 12px" }}>
              Chưa có chat 1-1. Bấm icon chat để chọn người.
            </p>
          ) : (
            directChannels.map((channel) => (
              <ChannelItem
                key={channel.id}
                channel={channel}
                active={channel.id === activeChannelId}
                onClick={() => setActiveChannelId(channel.id)}
              />
            ))
          )}

          <div className="channel-list-header" style={{ marginTop: 6 }}>
            <span className="channel-label">Kênh</span>
            <button
              type="button"
              className="channel-create-btn"
              onClick={() => setCreateOpen(true)}
              title="Tạo nhóm chat"
              aria-label="Tạo nhóm chat"
            >
              <Icon name="plus" size={14} />
            </button>
          </div>
          {loadingChannels ? null : groupChannels.length === 0 ? (
            <p className="field-hint" style={{ padding: "8px 12px" }}>
              Chưa có kênh nhóm. Bấm + để tạo.
            </p>
          ) : (
            groupChannels.map((channel) => (
              <ChannelItem
                key={channel.id}
                channel={channel}
                active={channel.id === activeChannelId}
                onClick={() => setActiveChannelId(channel.id)}
              />
            ))
          )}
        </div>
      </aside>

      <section className="chat-main">
        <header className="chat-header">
          {isDirect && activeChannel?.peer ? (
            <Avatar person={activeChannel.peer} size="sm" />
          ) : (
            <span className="channel-hash large">
              {isDirect ? "@" : "#"}
            </span>
          )}
          <span>
            <strong>{activeTitle}</strong>
            <small>
              {activeChannel
                ? isDirect
                  ? "Chat 1-1 · Gõ @AI tạo task …"
                  : `${activeChannel.memberCount} thành viên · Gõ @AI tạo task …`
                : "Chọn cuộc trò chuyện để bắt đầu"}
            </small>
          </span>
          <div className="chat-members">
            <AvatarStack people={channelMembers.slice(0, 4)} />
            <AiAvatar size="sm" />
          </div>
        </header>

        <div className="message-list" ref={scrollRef}>
          {loadingMessages ? (
            <p className="field-hint">Đang tải tin nhắn…</p>
          ) : messages.length === 0 ? (
            <p className="field-hint">
              Chưa có tin nhắn. Hãy gửi tin đầu tiên hoặc thử{" "}
              <strong>@AI tạo task …</strong>
            </p>
          ) : (
            messages.map((message) => {
              const author =
                typeof message.author === "string" ? null : message.author;
              const isAi = author === null;
              return (
                <article
                  className={`message${message.mine ? " mine" : ""}${isAi ? " message-ai" : ""}`}
                  key={message.id}
                >
                  {isAi ? <AiAvatar /> : <Avatar person={author!} />}
                  <div className="message-body">
                    <header>
                      <strong>{isAi ? "AI Assistant" : author!.name}</strong>
                      {isAi ? (
                        <StatusBadge tone="ai">✦ AI</StatusBadge>
                      ) : null}
                      <time>{message.time}</time>
                    </header>
                    <p>{message.body}</p>
                    {message.draft ? (
                      <TaskDraftCard
                        draft={message.draft}
                        onApprove={() => {
                          updateDraft(message.draft!.id, "approved");
                          void Promise.resolve(
                            onTaskApproved(message.draft!),
                          );
                        }}
                        onReject={() => {
                          updateDraft(message.draft!.id, "rejected");
                          onToast("Đã từ chối task nháp");
                        }}
                        onEdit={() =>
                          onToast("Trình chỉnh sửa task nháp sẽ được mở")
                        }
                      />
                    ) : null}
                  </div>
                </article>
              );
            })
          )}
        </div>

        <footer className="chat-composer">
          <p>
            Gõ <strong>@AI tạo task tiêu đề công việc</strong> để nhận task
            nháp · AI chỉ đọc lệnh gọi đích danh
          </p>
          <div>
            <input
              value={value}
              disabled={!activeChannelId || sending}
              onChange={(event) => setValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void handleSend();
              }}
              placeholder={
                activeChannel
                  ? isDirect
                    ? `Nhắn tin cho ${activeTitle}...`
                    : `Nhắn tin cho #${activeChannel.displayName ?? activeChannel.name}...`
                  : "Chọn cuộc trò chuyện để nhắn tin"
              }
            />
            <button
              type="button"
              onClick={() => void handleSend()}
              aria-label="Gửi tin nhắn"
              disabled={!activeChannelId || sending || !value.trim()}
            >
              <Icon name="send" size={17} />
            </button>
          </div>
        </footer>
      </section>

      <CreateChannelModal
        open={createOpen}
        members={members}
        currentUserId={currentUserId}
        onClose={() => setCreateOpen(false)}
        onCreate={handleCreateChannel}
      />
      <CreateDirectModal
        open={directOpen}
        members={members}
        currentUserId={currentUserId}
        onClose={() => setDirectOpen(false)}
        onCreate={handleCreateDirect}
      />
    </div>
  );
}

function ChannelItem({
  channel,
  active,
  onClick,
}: {
  channel: ChatChannel;
  active: boolean;
  onClick: () => void;
}) {
  const isDirect = channel.type === "DIRECT";
  const title = channel.displayName ?? channel.name;
  const preview =
    channel.lastMessage?.body?.slice(0, 48) ?? "Chưa có tin nhắn";
  return (
    <button
      type="button"
      className={`channel-item${active ? " active" : ""}`}
      onClick={onClick}
    >
      {isDirect && channel.peer ? (
        <Avatar person={channel.peer} size="sm" />
      ) : (
        <span className="channel-hash">{isDirect ? "@" : "#"}</span>
      )}
      <span className="channel-copy">
        <strong>{title}</strong>
        <small>{preview}</small>
      </span>
    </button>
  );
}

function TaskDraftCard({
  draft,
  onApprove,
  onReject,
  onEdit,
}: {
  draft: AiTaskDraft;
  onApprove: () => void;
  onReject: () => void;
  onEdit: () => void;
}) {
  return (
    <div className="task-draft-card">
      <div className="draft-card-title">
        <strong>{draft.title}</strong>
        <PriorityBadge priority={draft.priority} />
      </div>
      <dl>
        <div>
          <dt>Người nhận</dt>
          <dd>
            <Avatar person={draft.assignee} size="sm" />
            {draft.assignee.name}
          </dd>
        </div>
        <div>
          <dt>Deadline</dt>
          <dd>{draft.deadline}</dd>
        </div>
        <div>
          <dt>Nhắc lịch</dt>
          <dd>{draft.reminder}</dd>
        </div>
      </dl>
      {draft.status === "pending" ? (
        <div className="inline-actions">
          <button
            type="button"
            className="button button-ai button-sm"
            onClick={onApprove}
          >
            <Icon name="check" size={14} /> Duyệt & tạo task
          </button>
          <button
            type="button"
            className="button button-ghost button-sm"
            onClick={onEdit}
          >
            Chỉnh sửa
          </button>
          <button
            type="button"
            className="button button-ghost button-sm"
            onClick={onReject}
          >
            Từ chối
          </button>
        </div>
      ) : (
        <StatusBadge tone={draft.status === "approved" ? "green" : "red"}>
          {draft.status === "approved"
            ? "✓ Đã duyệt và tạo task"
            : "Đã từ chối"}
        </StatusBadge>
      )}
    </div>
  );
}
