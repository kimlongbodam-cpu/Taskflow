"use client";

import { SettingsScreen } from "@/features/settings/settings-screen";
import { useWorkspace } from "@/shell/workspace-provider";

export default function SettingsPage() {
  const { showToast, refreshTasks } = useWorkspace();
  return (
    <SettingsScreen
      onToast={showToast}
      onMembersChanged={() => {
        // Reload members used by task assignee pickers
        void refreshTasks();
      }}
    />
  );
}
