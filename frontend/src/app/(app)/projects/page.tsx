"use client";

import { ProjectsScreen } from "@/features/projects/projects-screen";
import { fetchDepartments } from "@/platform/api/org-api";
import type { Department } from "@/platform/types";
import { useWorkspace } from "@/shell/workspace-provider";
import { useEffect, useState } from "react";

export default function ProjectsPage() {
  const {
    projects,
    projectsLoading,
    projectsError,
    refreshProjects,
    createProject,
    members,
    openCreateTask,
    showToast,
  } = useWorkspace();
  const [departments, setDepartments] = useState<Department[]>([]);

  useEffect(() => {
    void fetchDepartments()
      .then((res) => setDepartments(res.data))
      .catch(() => setDepartments([]));
  }, []);

  return (
    <ProjectsScreen
      projects={projects}
      loading={projectsLoading}
      error={projectsError}
      members={members}
      departments={departments}
      onRefresh={() => void refreshProjects()}
      onCreateProject={createProject}
      onCreateTask={openCreateTask}
      onToast={showToast}
    />
  );
}
