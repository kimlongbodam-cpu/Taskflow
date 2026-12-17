import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  ActorType,
  MembershipStatus,
  Prisma,
  TaskSource,
} from "@prisma/client";
import { createHash } from "node:crypto";
import { PrismaService } from "@/platform/database/prisma.service";
import { NotificationsService } from "@/modules/notifications/notifications.service";
import { RemindersService } from "@/modules/reminders/reminders.service";
import { RealtimeService } from "@/platform/realtime/realtime.service";
import { CreateTaskDto } from "./dto/create-task.dto";
import { ListTasksQuery } from "./dto/list-tasks.query";
import { UpdateTaskDto } from "./dto/update-task.dto";
import { assertTaskStatusTransition } from "./task-status-transition";
import {
  removeEmptyWeekMilestone,
  resolveAutoMilestone,
  syncMilestoneCompletion,
} from "@/modules/projects/milestone-sync";

const taskInclude = {
  assignees: {
    select: {
      assignedAt: true,
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          avatar: true,
        },
      },
    },
  },
  project: {
    select: {
      id: true,
      name: true,
    },
  },
  milestone: {
    select: {
      id: true,
      title: true,
      dueAt: true,
      doneAt: true,
    },
  },
  department: {
    select: {
      id: true,
      name: true,
    },
  },
  checklist: {
    orderBy: { position: "asc" as const },
  },
  labels: {
    include: {
      label: true,
    },
  },
  comments: {
    orderBy: { createdAt: "asc" as const },
    take: 50,
    include: {
      author: {
        select: { id: true, name: true, email: true, avatar: true },
      },
    },
  },
  attachments: {
    where: { resultId: null },
    orderBy: { createdAt: "desc" as const },
    take: 30,
    include: {
      uploader: { select: { id: true, name: true } },
    },
  },
  creator: {
    select: {
      id: true,
      name: true,
    },
  },
} satisfies Prisma.TaskInclude;

type TaskView = Prisma.TaskGetPayload<{ include: typeof taskInclude }>;

@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reminders: RemindersService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeService,
  ) {}

  async list(organizationId: string, query: ListTasksQuery) {
    const where: Prisma.TaskWhereInput = {
      organizationId,
      deletedAt: null,
      ...(query.status ? { status: query.status } : {}),
      ...(query.priority ? { priority: query.priority } : {}),
      ...(query.projectId ? { projectId: query.projectId } : {}),
      ...(query.assigneeId
        ? { assignees: { some: { userId: query.assigneeId } } }
        : {}),
      ...(query.search
        ? {
            OR: [
              { title: { contains: query.search, mode: "insensitive" } },
              { description: { contains: query.search, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const tasks = await this.prisma.task.findMany({
      where,
      include: taskInclude,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });
    const hasMore = tasks.length > query.limit;
    const items = hasMore ? tasks.slice(0, query.limit) : tasks;
    return {
      items: items.map((task) => this.present(task)),
      nextCursor: hasMore ? items.at(-1)?.id : undefined,
    };
  }

  async get(organizationId: string, taskId: string) {
    const task = await this.prisma.task.findFirst({
      where: { id: taskId, organizationId, deletedAt: null },
      include: taskInclude,
    });
    if (!task) this.throwNotFound();
    return this.present(task);
  }

  async create(
    organizationId: string,
    actorId: string,
    idempotencyKey: string | undefined,
    dto: CreateTaskDto,
  ) {
    if (!idempotencyKey?.trim()) {
      throw new BadRequestException({
        code: "IDEMPOTENCY_KEY_REQUIRED",
        message: "Thiếu header Idempotency-Key",
      });
    }

    const normalizedKey = idempotencyKey.trim().slice(0, 200);
    const requestHash = this.hashRequest(dto);
    const route = "POST:/tasks";
    const stored = await this.prisma.idempotencyKey.findUnique({
      where: {
        organizationId_userId_key_route: {
          organizationId,
          userId: actorId,
          key: normalizedKey,
          route,
        },
      },
    });
    if (stored) {
      if (stored.requestHash !== requestHash) {
        throw new ConflictException({
          code: "IDEMPOTENCY_KEY_REUSED",
          message: "Idempotency-Key đã được dùng với payload khác",
        });
      }
      return stored.responseBody;
    }

    await this.assertReferences(organizationId, dto);
    await this.assertMilestone(organizationId, dto.milestoneId, dto.projectId);
    await this.assertActiveMembers(organizationId, dto.assigneeIds);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const milestoneId =
          dto.milestoneId === undefined && dto.projectId && dto.dueAt
            ? await resolveAutoMilestone(
                tx,
                organizationId,
                dto.projectId,
                new Date(dto.dueAt),
              )
            : (dto.milestoneId ?? null);
        const task = await tx.task.create({
          data: {
            organizationId,
            projectId: dto.projectId,
            milestoneId,
            departmentId: dto.departmentId,
            creatorId: actorId,
            title: dto.title.trim(),
            description: dto.description?.trim(),
            priority: dto.priority,
            dueAt: dto.dueAt ? new Date(dto.dueAt) : undefined,
            source: TaskSource.MANUAL,
            // Nested create must use relation connects (composite FK org+task).
            assignees: {
              create: dto.assigneeIds.map((userId) => ({
                organization: { connect: { id: organizationId } },
                user: { connect: { id: userId } },
                assigner: { connect: { id: actorId } },
              })),
            },
          },
          include: taskInclude,
        });
        await syncMilestoneCompletion(tx, organizationId, [milestoneId]);
        const response = this.present(task);
        const responseJson = this.toJson(response);

        await Promise.all([
          tx.auditLog.create({
            data: {
              organizationId,
              actorType: ActorType.USER,
              actorId,
              actionType: "task.created",
              entityType: "task",
              entityId: task.id,
              payload: { after: responseJson },
            },
          }),
          tx.outboxEvent.create({
            data: {
              organizationId,
              eventType: "task.created",
              aggregateType: "task",
              aggregateId: task.id,
              payload: responseJson,
            },
          }),
          tx.idempotencyKey.create({
            data: {
              organizationId,
              userId: actorId,
              key: normalizedKey,
              route,
              requestHash,
              responseStatus: 201,
              responseBody: responseJson,
              expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
            },
          }),
        ]);
        return response;
      }).then(async (response) => {
        const task = response as {
          id?: string;
          title?: string;
          assignees?: Array<{ id: string }>;
        };
        if (task.id) {
          await this.reminders.rescheduleForTask(organizationId, task.id);
          this.realtime.emitToOrganization(
            organizationId,
            "task.created",
            response,
          );
          for (const assignee of task.assignees ?? []) {
            if (assignee.id === actorId) continue;
            await this.notifications.createAndPush({
              organizationId,
              userId: assignee.id,
              type: "task.assigned",
              title: "Task mới được giao",
              body: `Bạn được giao “${task.title ?? "task"}”`,
              dedupeKey: `task.assigned:${task.id}:${assignee.id}`,
              payload: { taskId: task.id },
            });
          }
        }
        return response;
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        const raced = await this.prisma.idempotencyKey.findUnique({
          where: {
            organizationId_userId_key_route: {
              organizationId,
              userId: actorId,
              key: normalizedKey,
              route,
            },
          },
        });
        if (raced?.requestHash === requestHash && raced.responseBody) {
          return raced.responseBody;
        }
      }
      throw error;
    }
  }

  async update(
    organizationId: string,
    actorId: string,
    taskId: string,
    dto: UpdateTaskDto,
  ) {
    const before = await this.prisma.task.findFirst({
      where: { id: taskId, organizationId, deletedAt: null },
      include: taskInclude,
    });
    if (!before) this.throwNotFound();
    if (dto.status) assertTaskStatusTransition(before.status, dto.status);

    await this.assertReferences(organizationId, dto);
    const nextProjectId =
      dto.projectId === undefined ? before.projectId : dto.projectId;
    let nextMilestoneId: string | null | undefined = dto.milestoneId;
    // Re-pick the milestone by deadline when the caller did not choose one and
    // the project/deadline change makes the current assignment stale.
    let autoMilestone = false;
    const nextDueAt = dto.dueAt ? new Date(dto.dueAt) : before.dueAt;
    if (nextMilestoneId) {
      await this.assertMilestone(organizationId, nextMilestoneId, nextProjectId);
    } else if (nextMilestoneId === undefined) {
      const projectChanged = nextProjectId !== before.projectId;
      const dueChanged =
        Boolean(dto.dueAt) &&
        before.dueAt?.getTime() !== nextDueAt?.getTime();
      if (dto.autoMilestone) {
        nextMilestoneId = null;
        autoMilestone = Boolean(nextProjectId && nextDueAt);
      } else if (projectChanged) {
        // Old milestone belongs to the old project.
        nextMilestoneId = null;
        autoMilestone = Boolean(nextProjectId && nextDueAt);
      } else if (dueChanged && nextProjectId && nextDueAt) {
        if (before.milestone) {
          // Keep it while the new deadline still fits inside the milestone.
          autoMilestone =
            before.milestone.dueAt.getTime() < nextDueAt.getTime();
        } else {
          // First deadline for a task that never had a milestone.
          autoMilestone = before.dueAt === null;
        }
      }
    }
    if (dto.assigneeIds) {
      await this.assertActiveMembers(organizationId, dto.assigneeIds);
    }

    return this.prisma.$transaction(async (tx) => {
      if (autoMilestone && nextProjectId && nextDueAt) {
        nextMilestoneId = await resolveAutoMilestone(
          tx,
          organizationId,
          nextProjectId,
          nextDueAt,
        );
      }
      const updated = await tx.task.updateMany({
        where: {
          id: taskId,
          organizationId,
          deletedAt: null,
          version: dto.version,
        },
        data: {
          title: dto.title?.trim(),
          description: dto.description?.trim(),
          status: dto.status,
          priority: dto.priority,
          progress:
            dto.status === "DONE" ? 100 : dto.progress,
          dueAt: dto.dueAt ? new Date(dto.dueAt) : undefined,
          projectId:
            dto.projectId === undefined ? undefined : dto.projectId,
          milestoneId: nextMilestoneId,
          departmentId:
            dto.departmentId === undefined ? undefined : dto.departmentId,
          version: { increment: 1 },
        },
      });
      if (updated.count !== 1) {
        throw new ConflictException({
          code: "TASK_VERSION_CONFLICT",
          message: "Task đã được người khác cập nhật; hãy tải lại dữ liệu",
        });
      }

      if (dto.assigneeIds) {
        await tx.taskAssignee.deleteMany({
          where: { organizationId, taskId },
        });
        await tx.taskAssignee.createMany({
          data: dto.assigneeIds.map((userId) => ({
            organizationId,
            taskId,
            userId,
            assignedBy: actorId,
          })),
        });
      }

      await syncMilestoneCompletion(tx, organizationId, [
        before.milestoneId,
        nextMilestoneId === undefined ? before.milestoneId : nextMilestoneId,
      ]);
      if (
        before.milestoneId &&
        nextMilestoneId !== undefined &&
        nextMilestoneId !== before.milestoneId
      ) {
        await removeEmptyWeekMilestone(tx, organizationId, before.milestoneId);
      }

      const after = await tx.task.findUniqueOrThrow({
        where: { id: taskId },
        include: taskInclude,
      });
      const beforeJson = this.toJson(this.present(before));
      const afterView = this.present(after);
      const afterJson = this.toJson(afterView);

      await Promise.all([
        tx.auditLog.create({
          data: {
            organizationId,
            actorType: ActorType.USER,
            actorId,
            actionType: "task.updated",
            entityType: "task",
            entityId: taskId,
            payload: { before: beforeJson, after: afterJson },
          },
        }),
        tx.outboxEvent.create({
          data: {
            organizationId,
            eventType: "task.updated",
            aggregateType: "task",
            aggregateId: taskId,
            payload: afterJson,
          },
        }),
      ]);
      return afterView;
    }).then(async (afterView) => {
      await this.reminders.rescheduleForTask(organizationId, taskId);
      this.realtime.emitToOrganization(
        organizationId,
        "task.updated",
        afterView,
      );
      return afterView;
    });
  }

  async remove(organizationId: string, actorId: string, taskId: string) {
    const before = await this.prisma.task.findFirst({
      where: { id: taskId, organizationId, deletedAt: null },
      include: taskInclude,
    });
    if (!before) this.throwNotFound();

    await this.prisma.$transaction([
      this.prisma.task.update({
        where: { id: taskId },
        data: { deletedAt: new Date(), version: { increment: 1 } },
      }),
      this.prisma.auditLog.create({
        data: {
          organizationId,
          actorType: ActorType.USER,
          actorId,
          actionType: "task.deleted",
          entityType: "task",
          entityId: taskId,
          payload: { before: this.toJson(this.present(before)) },
        },
      }),
      this.prisma.outboxEvent.create({
        data: {
          organizationId,
          eventType: "task.deleted",
          aggregateType: "task",
          aggregateId: taskId,
          payload: { taskId },
        },
      }),
      this.prisma.reminder.updateMany({
        where: {
          organizationId,
          taskId,
          status: "SCHEDULED",
        },
        data: { status: "CANCELLED" },
      }),
    ]);
    await syncMilestoneCompletion(this.prisma, organizationId, [
      before.milestoneId,
    ]);
    this.realtime.emitToOrganization(organizationId, "task.deleted", {
      id: taskId,
      deleted: true,
    });
    return { id: taskId, deleted: true };
  }

  private async assertActiveMembers(
    organizationId: string,
    userIds: string[],
  ) {
    const count = await this.prisma.organizationMember.count({
      where: {
        organizationId,
        userId: { in: userIds },
        status: MembershipStatus.ACTIVE,
      },
    });
    if (count !== userIds.length) {
      throw new BadRequestException({
        code: "INVALID_ASSIGNEE",
        message: "Người nhận phải là thành viên đang hoạt động trong tổ chức",
      });
    }
  }

  private async assertMilestone(
    organizationId: string,
    milestoneId: string | null | undefined,
    projectId: string | null | undefined,
  ) {
    if (!milestoneId) return;
    const milestone = await this.prisma.milestone.findFirst({
      where: { id: milestoneId, organizationId },
      select: { projectId: true },
    });
    if (!milestone || milestone.projectId !== projectId) {
      throw new BadRequestException({
        code: "INVALID_MILESTONE",
        message: "Milestone phải thuộc cùng dự án với task",
      });
    }
  }

  private async assertReferences(
    organizationId: string,
    dto: {
      projectId?: string | null;
      departmentId?: string | null;
    },
  ) {
    if (dto.projectId) {
      const project = await this.prisma.project.findFirst({
        where: { id: dto.projectId, organizationId, deletedAt: null },
        select: { id: true },
      });
      if (!project) {
        throw new BadRequestException({
          code: "INVALID_PROJECT",
          message: "Dự án không tồn tại trong tổ chức hiện tại",
        });
      }
    }
    if (dto.departmentId) {
      const department = await this.prisma.department.findFirst({
        where: { id: dto.departmentId, organizationId },
        select: { id: true },
      });
      if (!department) {
        throw new BadRequestException({
          code: "INVALID_DEPARTMENT",
          message: "Phòng ban không tồn tại trong tổ chức hiện tại",
        });
      }
    }
  }

  private present(task: TaskView) {
    return {
      id: task.id,
      organizationId: task.organizationId,
      title: task.title,
      description: task.description,
      status: task.status,
      priority: task.priority,
      progress: task.progress,
      dueAt: task.dueAt,
      source: task.source,
      version: task.version,
      project: task.project,
      milestone: task.milestone,
      department: task.department,
      creator: task.creator,
      assignees: task.assignees.map(({ user, assignedAt }) => ({
        ...user,
        assignedAt,
      })),
      checklist: task.checklist.map((c) => ({
        id: c.id,
        title: c.title,
        isDone: c.isDone,
        position: c.position,
      })),
      labels: (task.labels ?? []).map((tl) => ({
        id: tl.label.id,
        name: tl.label.name,
        color: tl.label.color,
      })),
      comments: (task.comments ?? []).map((c) => ({
        id: c.id,
        body: c.body,
        mentionedUserIds: c.mentionedUserIds,
        createdAt: c.createdAt,
        author: c.author,
      })),
      attachments: (task.attachments ?? []).map((a) => ({
        id: a.id,
        url: a.url ?? null,
        fileName: a.fileName,
        mimeType: a.mimeType,
        sizeBytes: a.sizeBytes,
        createdAt: a.createdAt,
        uploader: a.uploader,
        downloadUrl: `/api/v1/tasks/attachments/${a.id}/download`,
      })),
      // Summary for list/board cards (không cần mở task)
      commentCount: (task.comments ?? []).length,
      attachmentCount: (task.attachments ?? []).length,
      checklistDone: (task.checklist ?? []).filter((c) => c.isDone).length,
      checklistTotal: (task.checklist ?? []).length,
      lastComment: (() => {
        const list = task.comments ?? [];
        if (!list.length) return null;
        const last = list[list.length - 1];
        return {
          id: last.id,
          body: last.body.slice(0, 120),
          authorName: last.author?.name ?? "?",
          createdAt: last.createdAt,
          mentionedUserIds: last.mentionedUserIds ?? [],
        };
      })(),
      mentionedUserIds: Array.from(
        new Set(
          (task.comments ?? []).flatMap((c) => c.mentionedUserIds ?? []),
        ),
      ),
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
    };
  }

  private hashRequest(dto: CreateTaskDto) {
    return createHash("sha256")
      .update(JSON.stringify(dto))
      .digest("hex");
  }

  private toJson(value: unknown): Prisma.InputJsonValue {
    return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
  }

  private throwNotFound(): never {
    throw new NotFoundException({
      code: "TASK_NOT_FOUND",
      message: "Task không tồn tại hoặc không thuộc tổ chức hiện tại",
    });
  }
}
