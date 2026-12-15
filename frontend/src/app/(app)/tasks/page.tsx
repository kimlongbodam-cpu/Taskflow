"use client";

import { TaskBoard } from "@/features/tasks/task-board";
import { useAuth } from "@/platform/auth/auth-provider";
import { useWorkspace } from "@/shell/workspace-provider";

export default function TasksPage() {
  const { user } = useAuth();
  const {
    tasks,
    members,
    projects,
    tasksLoading,
    tasksError,
    refreshTasks,
    openCreateTask,
    openEditTask,
    updateTaskStatus,
  } = useWorkspace();

  return (
    <TaskBoard
      tasks={tasks}
      members={members}
      projects={projects}
      currentUserId={user?.id}
      loading={tasksLoading}
      error={tasksError}
      onRefresh={() => void refreshTasks()}
      onStatusChange={(taskId, status) => void updateTaskStatus(taskId, status)}
      onCreateTask={() => openCreateTask()}
      onEditTask={openEditTask}
    />
  );
}
