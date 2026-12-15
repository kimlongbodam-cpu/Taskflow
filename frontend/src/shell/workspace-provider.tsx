"use client";

import { ApiError } from "@/platform/api/api-client";
import { formatApiError, logApiError } from "@/platform/api/format-api-error";
import { fetchMembers } from "@/platform/api/org-api";
import {
  createProjectRequest,
  deleteProjectRequest,
  listProjects,
  updateProjectRequest,
} from "@/platform/api/projects-api";
import {
  createTaskRequest,
  deleteTaskRequest,
  getTaskRequest,
  listTasks,
  updateTaskRequest,
} from "@/platform/api/tasks-api";
import type { TaskEditPayload } from "@/features/tasks/task-edit-modal";
import { useAuth } from "@/platform/auth/auth-provider";
import { mapApiProjectToUi } from "@/platform/projects/map-project";
import {
  mapApiTaskToUi,
  personFromUser,
  STATUS_LABEL,
  toApiStatus,
} from "@/platform/tasks/map-task";
import type {
  CreateProjectInput,
  CreateTaskInput,
  Person,
  Project,
  Task,
  TaskStatus,
} from "@/platform/types";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

interface WorkspaceContextValue {
  tasks: Task[];
  tasksLoading: boolean;
  tasksError: string | null;
  members: Person[];
  refreshTasks: () => Promise<void>;
  projects: Project[];
  projectsLoading: boolean;
  projectsError: string | null;
  refreshProjects: () => Promise<void>;
  createProject: (input: CreateProjectInput) => Promise<void>;
  updateProject: (
    projectId: string,
    input: Parameters<typeof updateProjectRequest>[1],
  ) => Promise<void>;
  deleteProject: (projectId: string) => Promise<void>;
  toastMessage: string;
  showToast: (message: string) => void;
  modalOpen: boolean;
  defaultTaskProjectId: string | null;
  openCreateTask: (projectId?: string) => void;
  closeCreateTask: () => void;
  createTask: (input: CreateTaskInput) => Promise<void>;
  updateTaskStatus: (taskId: string, status: TaskStatus) => Promise<void>;
  editingTask: Task | null;
  openEditTask: (task: Task) => void;
  openTaskById: (taskId: string) => Promise<void>;
  closeEditTask: () => void;
  patchEditingTask: (task: Task) => void;
  updateTask: (
    taskId: string,
    version: number,
    input: TaskEditPayload,
  ) => Promise<void>;
  deleteTask: (taskId: string) => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { organizationId, isAuthenticated, user } = useAuth();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [members, setMembers] = useState<Person[]>([]);
  const [tasksLoading, setTasksLoading] = useState(true);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [tasksError, setTasksError] = useState<string | null>(null);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [defaultTaskProjectId, setDefaultTaskProjectId] = useState<
    string | null
  >(null);
  const [toastMessage, setToastMessage] = useState("");

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(""), 2800);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement;
      if (
        event.key.toLocaleLowerCase() === "c" &&
        !event.ctrlKey &&
        !event.metaKey &&
        !["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)
      ) {
        setDefaultTaskProjectId(null);
        setModalOpen(true);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const openCreateTask = useCallback((projectId?: string) => {
    setDefaultTaskProjectId(projectId ?? null);
    setModalOpen(true);
  }, []);

  const closeCreateTask = useCallback(() => {
    setModalOpen(false);
    setDefaultTaskProjectId(null);
  }, []);

  const refreshTasks = useCallback(async () => {
    if (!organizationId || !isAuthenticated) return;
    setTasksLoading(true);
    setTasksError(null);
    try {
      const [tasksRes, membersRes] = await Promise.all([
        listTasks({ limit: 500 }),
        fetchMembers(organizationId),
      ]);
      setTasks(
        tasksRes.data.items.map((item) =>
          mapApiTaskToUi(item, user?.id),
        ),
      );
      setMembers(membersRes.data.map((member) => personFromUser(member)));
    } catch (error) {
      logApiError(error, "refreshTasks");
      const message = formatApiError(error, "Không tải được danh sách task");
      setTasksError(message);
      showToast(message);
    } finally {
      setTasksLoading(false);
    }
  }, [organizationId, isAuthenticated, showToast, user?.id]);

  const refreshProjects = useCallback(async () => {
    if (!organizationId || !isAuthenticated) return;
    setProjectsLoading(true);
    setProjectsError(null);
    try {
      const { data } = await listProjects({ limit: 100 });
      setProjects(data.items.map(mapApiProjectToUi));
    } catch (error) {
      logApiError(error, "refreshProjects");
      const message = formatApiError(
        error,
        "Không tải được danh sách dự án",
      );
      setProjectsError(message);
      showToast(message);
    } finally {
      setProjectsLoading(false);
    }
  }, [organizationId, isAuthenticated, showToast]);

  useEffect(() => {
    void refreshTasks();
    void refreshProjects();
  }, [refreshTasks, refreshProjects]);

  const createTask = useCallback(
    async (input: CreateTaskInput) => {
      try {
        const { data } = await createTaskRequest(input);
        const uiTask = mapApiTaskToUi(data, user?.id);
        setTasks((current) => [uiTask, ...current]);
        showToast(`Đã tạo task ${uiTask.code} “${uiTask.title}”`);
        setModalOpen(false);
        setDefaultTaskProjectId(null);
        if (input.projectId) void refreshProjects();
      } catch (error) {
        logApiError(error, "createTask");
        const message = formatApiError(error, "Không tạo được task");
        showToast(message);
        throw error;
      }
    },
    [showToast, refreshProjects, user?.id],
  );

  const createProject = useCallback(
    async (input: CreateProjectInput) => {
      try {
        const { data } = await createProjectRequest(input);
        const uiProject = mapApiProjectToUi(data);
        setProjects((current) => [uiProject, ...current]);
        showToast(`Đã tạo dự án “${uiProject.name}”`);
      } catch (error) {
        logApiError(error, "createProject");
        const message = formatApiError(error, "Không tạo được dự án");
        showToast(message);
        throw error;
      }
    },
    [showToast],
  );

  const updateProject = useCallback(
    async (
      projectId: string,
      input: Parameters<typeof updateProjectRequest>[1],
    ) => {
      try {
        const { data } = await updateProjectRequest(projectId, input);
        const uiProject = mapApiProjectToUi(data);
        setProjects((list) =>
          list.map((p) => (p.id === projectId ? uiProject : p)),
        );
        showToast(`Đã cập nhật dự án “${uiProject.name}”`);
      } catch (error) {
        logApiError(error, "updateProject");
        showToast(formatApiError(error, "Không cập nhật được dự án"));
        throw error;
      }
    },
    [showToast],
  );

  const deleteProject = useCallback(
    async (projectId: string) => {
      try {
        await deleteProjectRequest(projectId);
        setProjects((list) => list.filter((p) => p.id !== projectId));
        showToast("Đã xóa dự án — các task vẫn được giữ lại");
        void refreshTasks();
      } catch (error) {
        logApiError(error, "deleteProject");
        showToast(formatApiError(error, "Không xóa được dự án"));
        throw error;
      }
    },
    [showToast, refreshTasks],
  );

  const updateTaskStatus = useCallback(
    async (taskId: string, status: TaskStatus) => {
      const current = tasks.find((task) => task.id === taskId);
      if (!current || current.status === status) return;

      const previous = current;
      setTasks((list) =>
        list.map((task) =>
          task.id === taskId
            ? {
                ...task,
                status,
                progress: status === "done" ? 100 : task.progress,
              }
            : task,
        ),
      );

      try {
        const { data } = await updateTaskRequest(taskId, {
          version: previous.version,
          status: toApiStatus(status),
        });
        const uiTask = mapApiTaskToUi(data, user?.id);
        setTasks((list) =>
          list.map((task) => (task.id === taskId ? uiTask : task)),
        );
        showToast(`Đã chuyển task sang “${STATUS_LABEL[status]}”`);
        if (previous.projectId || uiTask.projectId) void refreshProjects();
      } catch (error) {
        setTasks((list) =>
          list.map((task) => (task.id === taskId ? previous : task)),
        );
        logApiError(error, "updateTaskStatus");
        const message = formatApiError(
          error,
          "Không cập nhật được trạng thái",
        );
        showToast(message);
        if (
          error instanceof ApiError &&
          error.code === "TASK_VERSION_CONFLICT"
        ) {
          void refreshTasks();
        }
      }
    },
    [tasks, showToast, refreshTasks, refreshProjects, user?.id],
  );

  const openEditTask = useCallback((task: Task) => {
    setEditingTask(task);
  }, []);

  const closeEditTask = useCallback(() => {
    setEditingTask(null);
  }, []);

  /** Opens a task even if it is not in the loaded list yet (e.g. from a notification). */
  const openTaskById = useCallback(
    async (taskId: string) => {
      const known = tasks.find((task) => task.id === taskId);
      if (known) {
        setEditingTask(known);
        return;
      }
      try {
        const { data } = await getTaskRequest(taskId);
        setEditingTask(mapApiTaskToUi(data, user?.id));
      } catch (error) {
        showToast(formatApiError(error, "Task không còn tồn tại"));
      }
    },
    [tasks, user?.id, showToast],
  );

  const patchEditingTask = useCallback((task: Task) => {
    setEditingTask(task);
    setTasks((list) =>
      list.map((item) => (item.id === task.id ? { ...item, ...task } : item)),
    );
  }, []);

  const updateTask = useCallback(
    async (taskId: string, version: number, input: TaskEditPayload) => {
      try {
        const { data } = await updateTaskRequest(taskId, {
          version,
          title: input.title,
          description: input.description,
          priority: input.priority,
          status: toApiStatus(input.status),
          dueAt: input.dueAt,
          projectId: input.projectId,
          assigneeIds: input.assigneeIds,
        });
        const uiTask = mapApiTaskToUi(data, user?.id);
        setTasks((list) =>
          list.map((task) => (task.id === taskId ? uiTask : task)),
        );
        setEditingTask(null);
        showToast(`Đã cập nhật “${uiTask.title}”`);
        void refreshProjects();
      } catch (error) {
        logApiError(error, "updateTask");
        const message = formatApiError(error, "Không cập nhật được task");
        showToast(message);
        if (
          error instanceof ApiError &&
          error.code === "TASK_VERSION_CONFLICT"
        ) {
          void refreshTasks();
        }
        throw error;
      }
    },
    [showToast, refreshProjects, refreshTasks, user?.id],
  );

  const deleteTask = useCallback(
    async (taskId: string) => {
      try {
        await deleteTaskRequest(taskId);
        setTasks((list) => list.filter((task) => task.id !== taskId));
        setEditingTask(null);
        showToast("Đã xóa task");
        void refreshProjects();
      } catch (error) {
        logApiError(error, "deleteTask");
        const message = formatApiError(error, "Không xóa được task");
        showToast(message);
        throw error;
      }
    },
    [showToast, refreshProjects],
  );

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      tasks,
      tasksLoading,
      tasksError,
      members,
      refreshTasks,
      projects,
      projectsLoading,
      projectsError,
      refreshProjects,
      createProject,
      updateProject,
      deleteProject,
      toastMessage,
      showToast,
      modalOpen,
      defaultTaskProjectId,
      openCreateTask,
      closeCreateTask,
      createTask,
      updateTaskStatus,
      editingTask,
      openEditTask,
      closeEditTask,
      patchEditingTask,
      updateTask,
      deleteTask,
      openTaskById,
    }),
    [
      tasks,
      tasksLoading,
      tasksError,
      members,
      refreshTasks,
      projects,
      projectsLoading,
      projectsError,
      refreshProjects,
      createProject,
      updateProject,
      deleteProject,
      toastMessage,
      showToast,
      modalOpen,
      defaultTaskProjectId,
      openCreateTask,
      closeCreateTask,
      createTask,
      updateTaskStatus,
      editingTask,
      openEditTask,
      closeEditTask,
      patchEditingTask,
      updateTask,
      deleteTask,
      openTaskById,
    ],
  );

  return (
    <WorkspaceContext.Provider value={value}>
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error("useWorkspace must be used within WorkspaceProvider");
  }
  return ctx;
}
