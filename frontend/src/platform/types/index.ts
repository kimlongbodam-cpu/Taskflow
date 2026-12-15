export type ModuleId = "dashboard" | "tasks" | "projects" | "settings";

export type TaskStatus = "new" | "doing" | "review" | "done";
export type ApiTaskStatus = "NEW" | "DOING" | "REVIEW" | "DONE";
export type Priority = "P1" | "P2" | "P3" | "P4";
export type OrganizationRole = "ADMIN" | "MANAGER" | "MEMBER";

export interface Person {
  id: string;
  name: string;
  initials: string;
  color: string;
  role?: string;
  email?: string;
}

export interface TaskChecklistItem {
  id: string;
  title: string;
  isDone: boolean;
  position?: number;
}

export interface TaskLabel {
  id: string;
  name: string;
  color: string;
}

export interface TaskComment {
  id: string;
  body: string;
  mentionedUserIds: string[];
  createdAt: string;
  author: {
    id: string;
    name: string;
    email: string;
    avatar: string | null;
  };
}

export interface TaskAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  uploader?: { id: string; name: string } | null;
  downloadUrl?: string;
}

/** Where a task sits relative to its deadline. */
export type DueState = "overdue" | "today" | "week" | "later" | "none" | "done";

export interface Task {
  id: string;
  code: string;
  title: string;
  status: TaskStatus;
  priority: Priority;
  assignees: Person[];
  dueLabel: string;
  dueAt: string;
  dueState: DueState;
  progress?: number;
  project?: string;
  projectId?: string;
  creatorId?: string;
  completedAt?: string | null;
  /** Optimistic concurrency for PATCH /tasks/:id */
  version: number;
  description?: string | null;
  checklist?: TaskChecklistItem[];
  labels?: TaskLabel[];
  comments?: TaskComment[];
  attachments?: TaskAttachment[];
  commentCount?: number;
  attachmentCount?: number;
  checklistDone?: number;
  checklistTotal?: number;
  lastComment?: {
    id: string;
    body: string;
    authorName: string;
    createdAt: string;
    mentionedUserIds: string[];
  } | null;
  mentionedUserIds?: string[];
  /** Current user is mentioned (set client-side) */
  mentionedMe?: boolean;
}

export type ProjectStatusApi = "ACTIVE" | "PAUSED" | "DONE";

export interface Project {
  id: string;
  name: string;
  description: string;
  progress: number;
  status: ProjectStatusApi;
  dueAt?: string;
  dueLabel: string;
  taskSummary: string;
  taskStats: { total: number; done: number; open: number; overdue: number };
  owner: Person;
}

export interface ApiProject {
  id: string;
  organizationId: string;
  name: string;
  description: string | null;
  status: ProjectStatusApi;
  progress: number;
  dueAt: string | null;
  owner: {
    id: string;
    name: string;
    email: string;
    avatar: string | null;
  };
  taskStats: { total: number; done: number; open: number; overdue: number };
  createdAt: string;
  updatedAt: string;
}

export interface CreateProjectInput {
  name: string;
  description?: string;
  ownerId?: string;
  dueAt?: string;
  status?: ProjectStatusApi;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
}

export interface Membership {
  role: OrganizationRole;
  status: string;
  joinedAt?: string | null;
  organization: {
    id: string;
    name: string;
    slug: string;
    timezone: string;
    status?: string;
  };
}

export interface MeResponse extends AuthUser {
  memberships: Membership[];
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  tokenType: string;
}

export type MembershipStatusApi = "ACTIVE" | "SUSPENDED";

export interface OrgMember {
  id: string;
  name: string;
  email: string;
  avatar?: string | null;
  role: OrganizationRole;
  status?: MembershipStatusApi;
  joinedAt?: string | null;
  temporaryPassword?: string;
}

export interface OrganizationInfo {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  status?: string;
  role?: OrganizationRole;
}

export interface ApiTask {
  id: string;
  organizationId: string;
  number: number;
  title: string;
  description: string | null;
  status: ApiTaskStatus;
  priority: Priority;
  progress: number;
  dueAt: string | null;
  version: number;
  project: { id: string; name: string } | null;
  creator: { id: string; name: string };
  assignees: Array<{
    id: string;
    name: string;
    email: string;
    avatar: string | null;
    assignedAt: string;
  }>;
  checklist: TaskChecklistItem[];
  labels?: TaskLabel[];
  comments?: TaskComment[];
  attachments?: TaskAttachment[];
  commentCount?: number;
  attachmentCount?: number;
  checklistDone?: number;
  checklistTotal?: number;
  lastComment?: Task["lastComment"];
  mentionedUserIds?: string[];
  completedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateTaskInput {
  title: string;
  description?: string;
  priority: Priority;
  dueAt?: string;
  assigneeIds: string[];
  projectId?: string;
}
