"use client";

import { ProjectsScreen } from "@/features/projects/projects-screen";
import { useAuth } from "@/platform/auth/auth-provider";
import { useWorkspace } from "@/shell/workspace-provider";

export default function ProjectsPage() {
  const { user, role } = useAuth();
  const { projects, projectsLoading, projectsError, refreshProjects, createProject, members } = useWorkspace();

  return (
    <ProjectsScreen
      projects={projects}
      loading={projectsLoading}
      error={projectsError}
      members={members}
      currentUserId={user?.id}
      canManage={role === "ADMIN" || role === "MANAGER"}
      onRefresh={() => void refreshProjects()}
      onCreateProject={createProject}
    />
  );
}
