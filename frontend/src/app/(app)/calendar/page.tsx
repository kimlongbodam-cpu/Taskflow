"use client";

import { CalendarScreen } from "@/features/calendar/calendar-screen";
import { useWorkspace } from "@/shell/workspace-provider";

export default function CalendarPage() {
  const { tasks, tasksLoading, showToast, openCreateTask, openEditTask } =
    useWorkspace();

  return (
    <CalendarScreen
      tasks={tasks}
      loading={tasksLoading}
      onToast={showToast}
      onCreateTask={() => openCreateTask()}
      onOpenTask={(task) => openEditTask(task)}
    />
  );
}
