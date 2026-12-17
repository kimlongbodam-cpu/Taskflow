import { Hono, type Context } from "hono";
import { IsOptional, IsString, MaxLength, MinLength } from "class-validator";
import { LoginDto } from "@/platform/auth/dto/login.dto";
import { RefreshTokenDto } from "@/platform/auth/dto/refresh-token.dto";
import { ListTasksQuery } from "@/modules/tasks/dto/list-tasks.query";
import { CreateTaskDto } from "@/modules/tasks/dto/create-task.dto";
import { UpdateTaskDto } from "@/modules/tasks/dto/update-task.dto";
import {
  CreateChecklistItemDto,
  CreateCommentDto,
  CreateLabelDto,
  SetTaskLabelsDto,
  UpdateChecklistItemDto,
  AddLinkAttachmentDto,
} from "@/modules/tasks/dto/task-extras.dto";
import { TaskResultDto } from "@/modules/tasks/dto/task-result.dto";
import type { Viewer } from "@/modules/tasks/task-results.service";
import { ListProjectsQuery } from "@/modules/projects/dto/list-projects.query";
import { CreateProjectDto } from "@/modules/projects/dto/create-project.dto";
import { UpdateProjectDto } from "@/modules/projects/dto/update-project.dto";
import { CreateMilestoneDto } from "@/modules/projects/dto/create-milestone.dto";
import { UpdateMilestoneDto } from "@/modules/projects/dto/update-milestone.dto";
import { CreateChannelDto } from "@/modules/chat/dto/create-channel.dto";
import { CreateDirectDto } from "@/modules/chat/dto/create-direct.dto";
import { CreateMessageDto } from "@/modules/chat/dto/create-message.dto";
import { ListMessagesQuery } from "@/modules/chat/dto/list-messages.query";
import { CreateDepartmentDto } from "@/modules/departments/dto/create-department.dto";
import { UpdateDepartmentDto } from "@/modules/departments/dto/update-department.dto";
import { InviteMemberDto } from "@/modules/members/dto/invite-member.dto";
import { UpdateMemberDto } from "@/modules/members/dto/update-member.dto";
import { DecideDraftDto } from "@/modules/reports/dto/decide-draft.dto";
import { jsonBody, ok, queryObject, requireAuth, requireOrg, roles, uuidParam, validateDto } from "./http";
import type { AppEnv } from "./types";

class UpdateOrganizationDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(200) name?: string;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(80) timezone?: string;
}

const ADMIN = "ADMIN";
const MANAGER = "MANAGER";

export const api = new Hono<AppEnv>();

// ── Health ─────────────────────────────────────────────────────────
api.get("/health", (c) => ok(c, { status: "ok", service: "teamflow-api", timestamp: new Date().toISOString() }));

// ── Auth ───────────────────────────────────────────────────────────
api.post("/auth/login", async (c) => ok(c, await c.get("svc").auth.login(await validateDto(LoginDto, await jsonBody(c))), 201));
api.post("/auth/refresh", async (c) => {
  const dto = await validateDto(RefreshTokenDto, await jsonBody(c));
  return ok(c, await c.get("svc").auth.refresh(dto.refreshToken), 201);
});
api.post("/auth/logout", async (c) => {
  const dto = await validateDto(RefreshTokenDto, await jsonBody(c));
  return ok(c, await c.get("svc").auth.logout(dto.refreshToken), 201);
});

// Everything below needs a signed-in user.
const authed = new Hono<AppEnv>();
authed.use(requireAuth);

// ── Me / organizations ─────────────────────────────────────────────
authed.get("/me", async (c) => {
  const user = c.get("user");
  const memberships = await c.get("db").organizationMember.findMany({
    where: { userId: user.id },
    select: {
      role: true,
      status: true,
      joinedAt: true,
      organization: { select: { id: true, name: true, slug: true, timezone: true, status: true } },
    },
    orderBy: { createdAt: "asc" },
  });
  return ok(c, { ...user, memberships });
});
authed.get("/organizations", async (c) =>
  ok(
    c,
    await c.get("db").organizationMember.findMany({
      where: { userId: c.get("user").id, status: "ACTIVE" },
      select: { role: true, organization: { select: { id: true, name: true, slug: true, timezone: true } } },
    }),
  ),
);

// Everything below also needs X-Organization-Id.
const org = new Hono<AppEnv>();
org.use(requireOrg);

org.get("/organization", async (c) => {
  const o = c.get("org");
  const row = await c.get("db").organization.findUniqueOrThrow({
    where: { id: o.id },
    select: { id: true, name: true, slug: true, timezone: true, status: true, createdAt: true },
  });
  return ok(c, { ...row, role: o.role });
});
org.patch("/organization", roles(ADMIN), async (c) => {
  const dto = await validateDto(UpdateOrganizationDto, await jsonBody(c));
  return ok(
    c,
    await c.get("db").organization.update({
      where: { id: c.get("org").id },
      data: { name: dto.name?.trim(), timezone: dto.timezone?.trim() },
      select: { id: true, name: true, slug: true, timezone: true, status: true },
    }),
  );
});

// ── Tasks ──────────────────────────────────────────────────────────
org.get("/tasks", async (c) => ok(c, await c.get("svc").tasks.list(c.get("org").id, await validateDto(ListTasksQuery, queryObject(c)))));
org.get("/tasks/meta/labels", async (c) => {
  const s = c.get("svc").extras;
  await s.ensureDefaultLabels(c.get("org").id);
  return ok(c, await s.listLabels(c.get("org").id));
});
org.post("/tasks/meta/labels", roles(ADMIN, MANAGER), async (c) =>
  ok(c, await c.get("svc").extras.createLabel(c.get("org").id, await validateDto(CreateLabelDto, await jsonBody(c))), 201),
);
org.get("/tasks/attachments/:attachmentId/download", async (c) => {
  const { row, body } = await c.get("svc").extras.readAttachment(c.get("org").id, uuidParam(c, "attachmentId"));
  return new Response(body, {
    headers: {
      "Content-Type": row.mimeType,
      "Content-Disposition": `attachment; filename="${encodeURIComponent(row.fileName)}"`,
    },
  });
});
org.get("/tasks/:taskId", async (c) => ok(c, await c.get("svc").tasks.get(c.get("org").id, uuidParam(c, "taskId"))));
org.post("/tasks", roles(ADMIN, MANAGER), async (c) =>
  ok(
    c,
    await c
      .get("svc")
      .tasks.create(c.get("org").id, c.get("user").id, c.req.header("idempotency-key"), await validateDto(CreateTaskDto, await jsonBody(c))),
    201,
  ),
);
org.patch("/tasks/:taskId", async (c) => {
  const taskId = uuidParam(c, "taskId");
  const dto = await validateDto(UpdateTaskDto, await jsonBody(c));
  return ok(c, await c.get("svc").tasks.update(c.get("org").id, c.get("user").id, taskId, dto));
});
org.delete("/tasks/:taskId", roles(ADMIN, MANAGER), async (c) =>
  ok(c, await c.get("svc").tasks.remove(c.get("org").id, c.get("user").id, uuidParam(c, "taskId"))),
);
org.post("/tasks/:taskId/checklist", async (c) => {
  const taskId = uuidParam(c, "taskId");
  return ok(c, await c.get("svc").extras.addChecklistItem(c.get("org").id, taskId, await validateDto(CreateChecklistItemDto, await jsonBody(c))), 201);
});
org.patch("/tasks/:taskId/checklist/:itemId", async (c) => {
  const taskId = uuidParam(c, "taskId");
  const itemId = uuidParam(c, "itemId");
  const dto = await validateDto(UpdateChecklistItemDto, await jsonBody(c));
  return ok(c, await c.get("svc").extras.updateChecklistItem(c.get("org").id, taskId, itemId, dto));
});
org.delete("/tasks/:taskId/checklist/:itemId", async (c) =>
  ok(c, await c.get("svc").extras.deleteChecklistItem(c.get("org").id, uuidParam(c, "taskId"), uuidParam(c, "itemId"))),
);
org.post("/tasks/:taskId/labels", async (c) => {
  const taskId = uuidParam(c, "taskId");
  return ok(c, await c.get("svc").extras.setTaskLabels(c.get("org").id, taskId, await validateDto(SetTaskLabelsDto, await jsonBody(c))), 201);
});
org.get("/tasks/:taskId/comments", async (c) => ok(c, await c.get("svc").extras.listComments(c.get("org").id, uuidParam(c, "taskId"))));
org.post("/tasks/:taskId/comments", async (c) => {
  const taskId = uuidParam(c, "taskId");
  const dto = await validateDto(CreateCommentDto, await jsonBody(c));
  return ok(c, await c.get("svc").extras.addComment(c.get("org").id, taskId, c.get("user").id, dto), 201);
});
org.get("/tasks/:taskId/attachments", async (c) => ok(c, await c.get("svc").extras.listAttachments(c.get("org").id, uuidParam(c, "taskId"))));
org.post("/tasks/:taskId/attachments", async (c) => {
  const taskId = uuidParam(c, "taskId");
  const form = await c.req.parseBody();
  const file = form.file;
  const upload =
    file instanceof File
      ? { originalname: file.name, mimetype: file.type, size: file.size, buffer: await file.arrayBuffer() }
      : (undefined as never);
  return ok(c, await c.get("svc").extras.uploadAttachment(c.get("org").id, taskId, c.get("user").id, upload), 201);
});
org.post("/tasks/:taskId/attachments/link", async (c) => {
  const taskId = uuidParam(c, "taskId");
  const dto = await validateDto(AddLinkAttachmentDto, await jsonBody(c));
  return ok(c, await c.get("svc").extras.addLinkAttachment(c.get("org").id, taskId, c.get("user").id, dto), 201);
});
org.delete("/tasks/:taskId/attachments/:attachmentId", async (c) =>
  ok(c, await c.get("svc").extras.deleteAttachment(c.get("org").id, uuidParam(c, "taskId"), uuidParam(c, "attachmentId"))),
);

// ── Task results ───────────────────────────────────────────────────
const viewer = (c: Context<AppEnv>): Viewer => ({ userId: c.get("user").id, role: c.get("org").role as Viewer["role"] });
org.get("/tasks/:taskId/results", async (c) => ok(c, await c.get("svc").results.listForTask(c.get("org").id, uuidParam(c, "taskId"), viewer(c))));
org.post("/tasks/:taskId/results", async (c) => {
  const taskId = uuidParam(c, "taskId");
  const dto = await validateDto(TaskResultDto, await jsonBody(c));
  return ok(c, await c.get("svc").results.create(c.get("org").id, taskId, viewer(c), dto), 201);
});
org.patch("/tasks/:taskId/results/:resultId", async (c) => {
  const [taskId, resultId] = [uuidParam(c, "taskId"), uuidParam(c, "resultId")];
  const dto = await validateDto(TaskResultDto, await jsonBody(c));
  return ok(c, await c.get("svc").results.update(c.get("org").id, taskId, resultId, viewer(c), dto));
});
org.delete("/tasks/:taskId/results/:resultId", async (c) =>
  ok(c, await c.get("svc").results.remove(c.get("org").id, uuidParam(c, "taskId"), uuidParam(c, "resultId"), viewer(c))),
);
org.post("/tasks/:taskId/results/:resultId/files", async (c) => {
  const [taskId, resultId] = [uuidParam(c, "taskId"), uuidParam(c, "resultId")];
  const form = await c.req.parseBody();
  const file = form.file;
  const upload =
    file instanceof File
      ? { originalname: file.name, mimetype: file.type, size: file.size, buffer: await file.arrayBuffer() }
      : (undefined as never);
  return ok(c, await c.get("svc").results.addFile(c.get("org").id, taskId, resultId, viewer(c), upload as never), 201);
});
org.get("/projects/:projectId/results", async (c) =>
  ok(c, await c.get("svc").results.listForProject(c.get("org").id, uuidParam(c, "projectId"), viewer(c))),
);

// ── Projects & milestones ──────────────────────────────────────────
org.get("/projects", async (c) => ok(c, await c.get("svc").projects.list(c.get("org").id, await validateDto(ListProjectsQuery, queryObject(c)))));
org.get("/projects/:projectId", async (c) => ok(c, await c.get("svc").projects.get(c.get("org").id, uuidParam(c, "projectId"))));
org.post("/projects", roles(ADMIN, MANAGER), async (c) =>
  ok(
    c,
    await c
      .get("svc")
      .projects.create(c.get("org").id, c.get("user").id, c.req.header("idempotency-key"), await validateDto(CreateProjectDto, await jsonBody(c))),
    201,
  ),
);
org.patch("/projects/:projectId", roles(ADMIN, MANAGER), async (c) => {
  const projectId = uuidParam(c, "projectId");
  const dto = await validateDto(UpdateProjectDto, await jsonBody(c));
  return ok(c, await c.get("svc").projects.update(c.get("org").id, c.get("user").id, projectId, dto));
});
org.delete("/projects/:projectId", roles(ADMIN, MANAGER), async (c) =>
  ok(c, await c.get("svc").projects.remove(c.get("org").id, c.get("user").id, uuidParam(c, "projectId"))),
);
org.get("/projects/:projectId/milestones", async (c) => ok(c, await c.get("svc").projects.listMilestones(c.get("org").id, uuidParam(c, "projectId"))));
org.post("/projects/:projectId/milestones/auto", roles(ADMIN, MANAGER), async (c) =>
  ok(c, await c.get("svc").projects.autoCreateMilestones(c.get("org").id, c.get("user").id, uuidParam(c, "projectId")), 201),
);
org.post("/projects/:projectId/milestones", roles(ADMIN, MANAGER), async (c) => {
  const projectId = uuidParam(c, "projectId");
  const dto = await validateDto(CreateMilestoneDto, await jsonBody(c));
  return ok(c, await c.get("svc").projects.createMilestone(c.get("org").id, c.get("user").id, projectId, dto), 201);
});
org.patch("/milestones/:milestoneId", roles(ADMIN, MANAGER), async (c) => {
  const milestoneId = uuidParam(c, "milestoneId");
  const dto = await validateDto(UpdateMilestoneDto, await jsonBody(c));
  return ok(c, await c.get("svc").projects.updateMilestone(c.get("org").id, c.get("user").id, milestoneId, dto));
});
org.delete("/milestones/:milestoneId", roles(ADMIN, MANAGER), async (c) =>
  ok(c, await c.get("svc").projects.removeMilestone(c.get("org").id, c.get("user").id, uuidParam(c, "milestoneId"))),
);

// ── Chat ───────────────────────────────────────────────────────────
org.get("/channels", async (c) => ok(c, await c.get("svc").chat.listChannels(c.get("org").id, c.get("user").id)));
org.post("/channels", async (c) =>
  ok(c, await c.get("svc").chat.createChannel(c.get("org").id, c.get("user").id, await validateDto(CreateChannelDto, await jsonBody(c))), 201),
);
org.post("/channels/direct", async (c) =>
  ok(c, await c.get("svc").chat.createDirect(c.get("org").id, c.get("user").id, await validateDto(CreateDirectDto, await jsonBody(c))), 201),
);
org.get("/channels/:channelId", async (c) => ok(c, await c.get("svc").chat.getChannel(c.get("org").id, c.get("user").id, uuidParam(c, "channelId"))));
org.get("/channels/:channelId/messages", async (c) => {
  const channelId = uuidParam(c, "channelId");
  const query = await validateDto(ListMessagesQuery, queryObject(c));
  return ok(c, await c.get("svc").chat.listMessages(c.get("org").id, c.get("user").id, channelId, query));
});
org.post("/channels/:channelId/messages", async (c) => {
  const channelId = uuidParam(c, "channelId");
  const dto = await validateDto(CreateMessageDto, await jsonBody(c));
  return ok(c, await c.get("svc").chat.sendMessage(c.get("org").id, c.get("user").id, channelId, dto), 201);
});
org.post("/channels/:channelId/read", async (c) => {
  const channelId = uuidParam(c, "channelId");
  const body = (await jsonBody(c)) as { messageId: string };
  return ok(c, await c.get("svc").chat.markRead(c.get("org").id, c.get("user").id, channelId, body.messageId), 201);
});

// ── Reminders / notifications ──────────────────────────────────────
const take = (v?: string) => Math.min(Math.max(Number(v) || 30, 1), 100);
org.get("/reminders", async (c) => ok(c, await c.get("svc").reminders.listForUser(c.get("org").id, c.get("user").id, take(c.req.query("limit")))));
org.get("/notifications", async (c) =>
  ok(c, await c.get("svc").notifications.list(c.get("org").id, c.get("user").id, take(c.req.query("limit")))),
);
org.post("/notifications/read-all", async (c) => ok(c, await c.get("svc").notifications.markAllRead(c.get("org").id, c.get("user").id), 201));
org.post("/notifications/:notificationId/read", async (c) =>
  ok(c, await c.get("svc").notifications.markRead(c.get("org").id, c.get("user").id, uuidParam(c, "notificationId")), 201),
);

// ── Departments / members ──────────────────────────────────────────
org.get("/departments", async (c) => ok(c, await c.get("svc").departments.list(c.get("org").id)));
org.post("/departments", roles(ADMIN, MANAGER), async (c) =>
  ok(c, await c.get("svc").departments.create(c.get("org").id, c.get("user").id, await validateDto(CreateDepartmentDto, await jsonBody(c))), 201),
);
org.patch("/departments/:departmentId", roles(ADMIN, MANAGER), async (c) => {
  const id = uuidParam(c, "departmentId");
  const dto = await validateDto(UpdateDepartmentDto, await jsonBody(c));
  return ok(c, await c.get("svc").departments.update(c.get("org").id, c.get("user").id, id, dto));
});
org.delete("/departments/:departmentId", roles(ADMIN), async (c) =>
  ok(c, await c.get("svc").departments.remove(c.get("org").id, c.get("user").id, uuidParam(c, "departmentId"))),
);
org.get("/members", async (c) => ok(c, await c.get("svc").members.list(c.get("org").id, c.req.query("status") as never)));
org.post("/members", roles(ADMIN, MANAGER), async (c) => {
  const o = c.get("org");
  const dto = await validateDto(InviteMemberDto, await jsonBody(c));
  return ok(c, await c.get("svc").members.invite(o.id, c.get("user").id, o.role as never, dto), 201);
});
org.patch("/members/:userId", roles(ADMIN), async (c) => {
  const o = c.get("org");
  const userId = uuidParam(c, "userId");
  const dto = await validateDto(UpdateMemberDto, await jsonBody(c));
  return ok(c, await c.get("svc").members.update(o.id, c.get("user").id, o.role as never, userId, dto));
});

// ── Reports / AI ───────────────────────────────────────────────────
org.get("/reports/summary", async (c) => ok(c, await c.get("svc").reports.getSummary(c.get("org").id)));
org.get("/reports/draft/latest", async (c) => ok(c, await c.get("svc").reports.latestDraft(c.get("org").id)));
org.post("/reports/draft", async (c) => ok(c, await c.get("svc").reports.generateDraft(c.get("org").id, c.get("user").id), 201));
org.post("/reports/draft/decide", async (c) => {
  const dto = await validateDto(DecideDraftDto, await jsonBody(c));
  return ok(c, await c.get("svc").reports.decideDraft(c.get("org").id, c.get("user").id, dto.draftId, dto.decision), 201);
});
org.get("/ai/center", async (c) => ok(c, await c.get("svc").ai.getOverview(c.get("org").id)));

authed.route("/", org);
api.route("/", authed);
