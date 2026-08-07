"use client";

import { DashboardScreen } from "@/features/dashboard/dashboard-screen";
import { useAuth } from "@/platform/auth/auth-provider";
import { useWorkspace } from "@/shell/workspace-provider";
import { useRouter } from "next/navigation";

export default function DashboardPage() {
  const { user } = useAuth();
  const {
    tasks,
    projects,
    tasksLoading,
    projectsLoading,
    openCreateTask,
    showToast,
  } = useWorkspace();
  const router = useRouter();

  return (
    <DashboardScreen
      userName={user?.name?.split(" ").slice(-1)[0] ?? user?.name}
      tasks={tasks}
      projects={projects}
      loading={tasksLoading || projectsLoading}
      onCreateTask={() => openCreateTask()}
      onNavigate={(view) => router.push(`/${view}`)}
      onToast={showToast}
    />
  );
}
