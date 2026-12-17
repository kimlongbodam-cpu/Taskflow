export type ModuleId =
  | "dashboard"
  | "tasks"
  | "projects"
  | "calendar"
  | "chat"
  | "ai"
  | "reports"
  | "settings";

/** @deprecated Prefer ModuleId */
export type ViewKey = ModuleId;

export type TaskStatus = "new" | "doing" | "review" | "done" | "paused";
export type ApiTaskStatus = "NEW" | "DOING" | "REVIEW" | "DONE" | "PAUSED";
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
  /** Set for link attachments; open this instead of downloading. */
  url?: string | null;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  uploader?: { id: string; name: string } | null;
  downloadUrl?: string;
}

export interface TaskResultLink {
  label: string;
  url: string;
}

export interface TaskResultMetric {
  name: string;
  value: number;
  unit: string;
}

export interface TaskResult {
  id: string;
  taskId: string;
  task: { id: string; title: string; status: string };
  note: string | null;
  links: TaskResultLink[];
  metrics: TaskResultMetric[];
  author: { id: string; name: string; email?: string; avatar?: string | null };
  attachments: TaskAttachment[];
  canEdit: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectResults {
  results: TaskResult[];
  totals: Array<TaskResultMetric & { count: number }>;
  summary: { results: number; tasks: number; links: number; files: number };
}

export interface Task {
  id: string;
  code: string;
  title: string;
  status: TaskStatus;
  priority: Priority;
  assignees: Person[];
  dueLabel: string;
  dueAt: string;
  progress?: number;
  project?: string;
  projectId?: string;
  milestone?: string;
  milestoneId?: string;
  risk?: string;
  reminder?: boolean;
  /** Optimistic concurrency for PATCH /tasks/:id */
  version: number;
  description?: string | null;
  checklist?: TaskChecklistItem[];
  labels?: TaskLabel[];
  comments?: TaskComment[];
  attachments?: TaskAttachment[];
  /** Aggregates for board/list without opening task */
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
  /** All user ids mentioned in any comment on this task */
  mentionedUserIds?: string[];
  /** Current user is mentioned (set client-side) */
  mentionedMe?: boolean;
}

export type ProjectHealth = "on-track" | "risk" | "done";
export type ProjectHealthApi = "ON_TRACK" | "RISK" | "LATE";
export type ProjectStatusApi = "ACTIVE" | "PAUSED" | "DONE";

export interface Milestone {
  id: string;
  projectId: string;
  title: string;
  dueAt: string;
  dueLabel: string;
  isDone: boolean;
  position: number;
  taskCount: number;
  doneTaskCount: number;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  department: string;
  departmentId?: string;
  progress: number;
  health: ProjectHealth;
  status?: ProjectStatusApi;
  dueAt?: string;
  dueLabel: string;
  taskSummary: string;
  members: Person[];
  ownerId?: string;
  milestones?: Milestone[];
  followUp?: string;
}

export interface ApiProject {
  id: string;
  organizationId: string;
  name: string;
  description: string | null;
  status: ProjectStatusApi;
  health: ProjectHealthApi;
  progress: number;
  startAt: string | null;
  dueAt: string | null;
  department: { id: string; name: string } | null;
  owner: {
    id: string;
    name: string;
    email: string;
    avatar: string | null;
  };
  milestones: ApiMilestone[];
  taskStats: { total: number; done: number; open: number };
  createdAt: string;
  updatedAt: string;
}

export interface ApiMilestone {
  id: string;
  organizationId: string;
  projectId: string;
  title: string;
  dueAt: string;
  doneAt: string | null;
  position: number;
  isDone: boolean;
  taskCount?: number;
  doneTaskCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateProjectInput {
  name: string;
  description?: string;
  departmentId?: string;
  ownerId?: string;
  startAt?: string;
  dueAt?: string;
  status?: ProjectStatusApi;
  health?: ProjectHealthApi;
}

export type ChannelTypeApi = "DIRECT" | "DEPARTMENT" | "CUSTOM" | "TASK";
export type MessageAuthorTypeApi = "USER" | "SYSTEM" | "AI";

export interface ChatChannel {
  id: string;
  name: string;
  type: ChannelTypeApi;
  memberCount: number;
  lastMessage: ChatMessage | null;
  lastReadMessageId?: string | null;
  /** Display label (peer name for DIRECT) */
  displayName?: string;
  peer?: Person | null;
}

export interface ChatMessage {
  id: string;
  channelId?: string;
  author: Person | "ai";
  body: string;
  time: string;
  createdAt?: string;
  mine?: boolean;
  draft?: AiTaskDraft;
}

export interface AiTaskDraft {
  id: string;
  title: string;
  assignee: Person;
  deadline: string;
  priority: Priority;
  reminder: string;
  status: "pending" | "approved" | "rejected";
  assigneeId?: string | null;
  sourceMessageId?: string;
}

export interface ApiChatMessage {
  id: string;
  organizationId: string;
  channelId: string;
  authorType: MessageAuthorTypeApi;
  author: {
    id: string;
    name: string;
    email: string;
    avatar: string | null;
  } | null;
  body: string;
  metadata?: {
    draft?: {
      id: string;
      title: string;
      priority: Priority;
      assigneeId?: string | null;
      assignee?: {
        id: string;
        name: string;
        email: string;
        avatar: string | null;
      } | null;
      deadline: string;
      reminder: string;
      status: "pending" | "approved" | "rejected";
      sourceMessageId?: string;
    };
  } | null;
  replyToId?: string | null;
  createdAt: string;
}

export interface ApiChatChannel {
  id: string;
  name: string;
  type: ChannelTypeApi;
  memberCount: number;
  lastMessage: ApiChatMessage | null;
  lastReadMessageId?: string | null;
  displayName?: string;
  peer?: {
    id: string;
    name: string;
    email: string;
    avatar: string | null;
  } | null;
}

export interface ReminderLog {
  id: string;
  action: string;
  channel: string;
  time: string;
  status: "sent" | "scheduled" | "failed" | "pending";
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

export type MembershipStatusApi = "INVITED" | "ACTIVE" | "SUSPENDED";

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

export interface Department {
  id: string;
  name: string;
  parentId?: string | null;
  parent?: { id: string; name: string } | null;
  managerId?: string | null;
  manager?: {
    id: string;
    name: string;
    email: string;
    avatar?: string | null;
  } | null;
  projectCount?: number;
  taskCount?: number;
  childCount?: number;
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
  title: string;
  description: string | null;
  status: ApiTaskStatus;
  priority: Priority;
  progress: number;
  dueAt: string | null;
  source: string;
  version: number;
  project: { id: string; name: string } | null;
  milestone?: {
    id: string;
    title: string;
    dueAt: string;
    doneAt: string | null;
  } | null;
  department: { id: string; name: string } | null;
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
  lastComment?: {
    id: string;
    body: string;
    authorName: string;
    createdAt: string;
    mentionedUserIds: string[];
  } | null;
  mentionedUserIds?: string[];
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
  /** Omit = auto by deadline; null = no milestone */
  milestoneId?: string | null;
  departmentId?: string;
}
