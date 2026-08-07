"use client";

import { TaskBoard } from "@/features/tasks/task-board";
import { useWorkspace } from "@/shell/workspace-provider";

export default function TasksPage() {
  const {
    tasks,
    tasksLoading,
    tasksError,
    refreshTasks,
    openCreateTask,
    openEditTask,
    showToast,
    updateTaskStatus,
  } = useWorkspace();

  return (
    <TaskBoard
      tasks={tasks}
      loading={tasksLoading}
      error={tasksError}
      onRefresh={() => void refreshTasks()}
      onStatusChange={(taskId, status) => {
        void updateTaskStatus(taskId, status);
      }}
      onCreateTask={() => openCreateTask()}
      onEditTask={openEditTask}
      onToast={showToast}
    />
  );
}
