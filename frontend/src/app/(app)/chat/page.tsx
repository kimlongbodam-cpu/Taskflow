"use client";

import { ChatScreen } from "@/features/chat/chat-screen";
import { useAuth } from "@/platform/auth/auth-provider";
import { useWorkspace } from "@/shell/workspace-provider";

export default function ChatPage() {
  const { user } = useAuth();
  const { approveAiDraft, showToast } = useWorkspace();

  return (
    <ChatScreen
      currentUserId={user?.id}
      onTaskApproved={approveAiDraft}
      onToast={showToast}
    />
  );
}
