"use client";

import { DashboardScreen } from "@/features/dashboard/dashboard-screen";
import { useAuth } from "@/platform/auth/auth-provider";
import { useWorkspace } from "@/shell/workspace-provider";

export default function DashboardPage() {
  const { user } = useAuth();
  const { tasks, tasksLoading, openCreateTask, openEditTask, updateTaskStatus } = useWorkspace();

  return (
    <DashboardScreen
      userId={user?.id}
      userName={user?.name?.split(" ").slice(-1)[0] ?? user?.name}
      tasks={tasks}
      loading={tasksLoading}
      onCreateTask={() => openCreateTask()}
      onOpenTask={openEditTask}
      onMarkDone={(task) => void updateTaskStatus(task.id, "done")}
    />
  );
}
