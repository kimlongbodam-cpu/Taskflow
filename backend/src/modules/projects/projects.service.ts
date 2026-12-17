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
  ProjectHealth,
  ProjectStatus,
  TaskStatus,
} from "@prisma/client";
import { createHash } from "node:crypto";
import { PrismaService } from "@/platform/database/prisma.service";
import { CreateMilestoneDto } from "./dto/create-milestone.dto";
import { CreateProjectDto } from "./dto/create-project.dto";
import { ListProjectsQuery } from "./dto/list-projects.query";
import { UpdateMilestoneDto } from "./dto/update-milestone.dto";
import {
  reorderMilestones,
  syncMilestoneCompletion,
  weekStartOf,
  weekTitle,
} from "./milestone-sync";
import { UpdateProjectDto } from "./dto/update-project.dto";

const projectInclude = {
  department: {
    select: { id: true, name: true },
  },
  owner: {
    select: { id: true, name: true, email: true, avatar: true },
  },
  milestones: {
    orderBy: [{ position: "asc" as const }, { dueAt: "asc" as const }],
    include: {
      tasks: {
        where: { deletedAt: null },
        select: { status: true },
      },
    },
  },
  _count: {
    select: {
      tasks: {
        where: { deletedAt: null },
      },
    },
  },
} satisfies Prisma.ProjectInclude;

type ProjectRow = Prisma.ProjectGetPayload<{ include: typeof projectInclude }>;

@Injectable()
export class ProjectsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(organizationId: string, query: ListProjectsQuery) {
    const where: Prisma.ProjectWhereInput = {
      organizationId,
      deletedAt: null,
      ...(query.status ? { status: query.status } : {}),
      ...(query.health ? { health: query.health } : {}),
      ...(query.departmentId ? { departmentId: query.departmentId } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: "insensitive" } },
              {
                description: { contains: query.search, mode: "insensitive" },
              },
            ],
          }
        : {}),
    };

    const rows = await this.prisma.project.findMany({
      where,
      include: projectInclude,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });
    const hasMore = rows.length > query.limit;
    const items = hasMore ? rows.slice(0, query.limit) : rows;
    const presented = await Promise.all(
      items.map((row) => this.presentWithStats(row)),
    );
    return {
      items: presented,
      nextCursor: hasMore ? items.at(-1)?.id : undefined,
    };
  }

  async get(organizationId: string, projectId: string) {
    const row = await this.prisma.project.findFirst({
      where: { id: projectId, organizationId, deletedAt: null },
      include: projectInclude,
    });
    if (!row) this.throwNotFound();
    return this.presentWithStats(row);
  }

  async create(
    organizationId: string,
    actorId: string,
    idempotencyKey: string | undefined,
    dto: CreateProjectDto,
  ) {
    if (!idempotencyKey?.trim()) {
      throw new BadRequestException({
        code: "IDEMPOTENCY_KEY_REQUIRED",
        message: "Thiếu header Idempotency-Key",
      });
    }

    const normalizedKey = idempotencyKey.trim().slice(0, 200);
    const requestHash = this.hashRequest(dto);
    const route = "POST:/projects";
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

    const ownerId = dto.ownerId ?? actorId;
    await this.assertActiveMember(organizationId, ownerId);
    if (dto.departmentId) {
      await this.assertDepartment(organizationId, dto.departmentId);
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const project = await tx.project.create({
          data: {
            organizationId,
            name: dto.name.trim(),
            description: dto.description?.trim(),
            departmentId: dto.departmentId,
            ownerId,
            startAt: dto.startAt ? new Date(dto.startAt) : undefined,
            dueAt: dto.dueAt ? new Date(dto.dueAt) : undefined,
            status: dto.status ?? ProjectStatus.ACTIVE,
            health: dto.health ?? ProjectHealth.ON_TRACK,
          },
          include: projectInclude,
        });
        const response = await this.presentWithStats(project, tx);
        const responseJson = this.toJson(response);

        await Promise.all([
          tx.auditLog.create({
            data: {
              organizationId,
              actorType: ActorType.USER,
              actorId,
              actionType: "project.created",
              entityType: "project",
              entityId: project.id,
              payload: { after: responseJson },
            },
          }),
          tx.outboxEvent.create({
            data: {
              organizationId,
              eventType: "project.created",
              aggregateType: "project",
              aggregateId: project.id,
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
    projectId: string,
    dto: UpdateProjectDto,
  ) {
    const before = await this.prisma.project.findFirst({
      where: { id: projectId, organizationId, deletedAt: null },
      include: projectInclude,
    });
    if (!before) this.throwNotFound();

    if (dto.ownerId) {
      await this.assertActiveMember(organizationId, dto.ownerId);
    }
    if (dto.departmentId) {
      await this.assertDepartment(organizationId, dto.departmentId);
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.project.update({
        where: { id: projectId },
        data: {
          name: dto.name?.trim(),
          description: dto.description?.trim(),
          departmentId:
            dto.departmentId === undefined ? undefined : dto.departmentId,
          ownerId: dto.ownerId,
          startAt:
            dto.startAt === undefined
              ? undefined
              : dto.startAt
                ? new Date(dto.startAt)
                : null,
          dueAt:
            dto.dueAt === undefined
              ? undefined
              : dto.dueAt
                ? new Date(dto.dueAt)
                : null,
          status: dto.status,
          health: dto.health,
          progress: dto.progress,
        },
      });

      const after = await tx.project.findFirstOrThrow({
        where: { id: projectId, organizationId, deletedAt: null },
        include: projectInclude,
      });
      const beforeView = await this.presentWithStats(before, tx);
      const afterView = await this.presentWithStats(after, tx);

      await Promise.all([
        tx.auditLog.create({
          data: {
            organizationId,
            actorType: ActorType.USER,
            actorId,
            actionType: "project.updated",
            entityType: "project",
            entityId: projectId,
            payload: {
              before: this.toJson(beforeView),
              after: this.toJson(afterView),
            },
          },
        }),
        tx.outboxEvent.create({
          data: {
            organizationId,
            eventType: "project.updated",
            aggregateType: "project",
            aggregateId: projectId,
            payload: this.toJson(afterView),
          },
        }),
      ]);
      return afterView;
    });
  }

  async remove(organizationId: string, actorId: string, projectId: string) {
    const before = await this.prisma.project.findFirst({
      where: { id: projectId, organizationId, deletedAt: null },
      include: projectInclude,
    });
    if (!before) this.throwNotFound();

    const beforeView = await this.presentWithStats(before);
    await this.prisma.$transaction([
      this.prisma.project.update({
        where: { id: projectId },
        data: { deletedAt: new Date() },
      }),
      this.prisma.auditLog.create({
        data: {
          organizationId,
          actorType: ActorType.USER,
          actorId,
          actionType: "project.deleted",
          entityType: "project",
          entityId: projectId,
          payload: { before: this.toJson(beforeView) },
        },
      }),
      this.prisma.outboxEvent.create({
        data: {
          organizationId,
          eventType: "project.deleted",
          aggregateType: "project",
          aggregateId: projectId,
          payload: { projectId },
        },
      }),
    ]);
    return { id: projectId, deleted: true };
  }

  async listMilestones(organizationId: string, projectId: string) {
    await this.assertProject(organizationId, projectId);
    const milestones = await this.prisma.milestone.findMany({
      where: { organizationId, projectId },
      orderBy: [{ position: "asc" }, { dueAt: "asc" }],
      include: {
        tasks: { where: { deletedAt: null }, select: { status: true } },
      },
    });
    return milestones.map((item) => this.presentMilestone(item));
  }

  /**
   * Creates one milestone per due-date week (Mon–Sun, Asia/Ho_Chi_Minh) from the
   * project's tasks that have a deadline but no milestone, links those tasks,
   * then re-orders all milestones by due date.
   */
  async autoCreateMilestones(
    organizationId: string,
    actorId: string,
    projectId: string,
  ) {
    await this.assertProject(organizationId, projectId);

    const candidates = await this.prisma.task.findMany({
      where: { organizationId, projectId, deletedAt: null, milestoneId: null },
      select: { id: true, dueAt: true },
    });
    const withDue = candidates.filter(
      (task): task is { id: string; dueAt: Date } => task.dueAt !== null,
    );
    const skippedNoDue = candidates.length - withDue.length;

    const groups = new Map<number, { id: string; dueAt: Date }[]>();
    for (const task of withDue) {
      const monday = weekStartOf(task.dueAt);
      groups.set(monday, [...(groups.get(monday) ?? []), task]);
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const createdIds: string[] = [];
      const touchedIds: string[] = [];
      for (const [monday, tasks] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
        const dueAt = new Date(Math.max(...tasks.map((t) => t.dueAt.getTime())));
        const title = weekTitle(monday);
        // Re-running reuses the week's milestone instead of duplicating it.
        const existing = await tx.milestone.findFirst({
          where: { organizationId, projectId, title },
        });
        const milestone = existing
          ? await tx.milestone.update({
              where: { id: existing.id },
              data: {
                dueAt:
                  existing.dueAt.getTime() >= dueAt.getTime()
                    ? existing.dueAt
                    : dueAt,
              },
            })
          : await tx.milestone.create({
              data: { organizationId, projectId, title, dueAt },
            });
        await tx.task.updateMany({
          where: { organizationId, id: { in: tasks.map((t) => t.id) } },
          data: { milestoneId: milestone.id, version: { increment: 1 } },
        });
        if (existing) touchedIds.push(milestone.id);
        else createdIds.push(milestone.id);
      }

      await reorderMilestones(tx, organizationId, projectId);
      await syncMilestoneCompletion(tx, organizationId, [
        ...createdIds,
        ...touchedIds,
      ]);

      const created = await tx.milestone.findMany({
        where: { id: { in: createdIds } },
        orderBy: { dueAt: "asc" },
        include: {
          tasks: { where: { deletedAt: null }, select: { status: true } },
        },
      });
      const views = created.map((item) => this.presentMilestone(item));
      if (withDue.length > 0) {
        await tx.auditLog.create({
          data: {
            organizationId,
            actorType: ActorType.USER,
            actorId,
            actionType: "milestone.auto_created",
            entityType: "project",
            entityId: projectId,
            payload: this.toJson({ milestones: views, linkedTasks: withDue.length }),
          },
        });
      }
      return views;
    });

    return {
      created: result,
      linkedTasks: withDue.length,
      skippedNoDue,
    };
  }

  async createMilestone(
    organizationId: string,
    actorId: string,
    projectId: string,
    dto: CreateMilestoneDto,
  ) {
    await this.assertProject(organizationId, projectId);

    const maxPosition = await this.prisma.milestone.aggregate({
      where: { organizationId, projectId },
      _max: { position: true },
    });

    return this.prisma.$transaction(async (tx) => {
      const milestone = await tx.milestone.create({
        data: {
          organizationId,
          projectId,
          title: dto.title.trim(),
          dueAt: new Date(dto.dueAt),
          position: dto.position ?? (maxPosition._max.position ?? -1) + 1,
        },
      });
      const view = this.presentMilestone(milestone);
      await Promise.all([
        tx.auditLog.create({
          data: {
            organizationId,
            actorType: ActorType.USER,
            actorId,
            actionType: "milestone.created",
            entityType: "milestone",
            entityId: milestone.id,
            payload: { after: this.toJson(view), projectId },
          },
        }),
        tx.outboxEvent.create({
          data: {
            organizationId,
            eventType: "milestone.created",
            aggregateType: "milestone",
            aggregateId: milestone.id,
            payload: this.toJson({ ...view, projectId }),
          },
        }),
      ]);
      return view;
    });
  }

  async updateMilestone(
    organizationId: string,
    actorId: string,
    milestoneId: string,
    dto: UpdateMilestoneDto,
  ) {
    const before = await this.prisma.milestone.findFirst({
      where: { id: milestoneId, organizationId },
    });
    if (!before) {
      throw new NotFoundException({
        code: "MILESTONE_NOT_FOUND",
        message: "Milestone không tồn tại trong tổ chức hiện tại",
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const milestone = await tx.milestone.update({
        where: { id: milestoneId },
        data: {
          title: dto.title?.trim(),
          dueAt: dto.dueAt ? new Date(dto.dueAt) : undefined,
          position: dto.position,
          doneAt:
            dto.done === undefined
              ? undefined
              : dto.done
                ? before.doneAt ?? new Date()
                : null,
        },
      });
      const view = this.presentMilestone(milestone);
      await Promise.all([
        tx.auditLog.create({
          data: {
            organizationId,
            actorType: ActorType.USER,
            actorId,
            actionType: "milestone.updated",
            entityType: "milestone",
            entityId: milestoneId,
            payload: {
              before: this.toJson(this.presentMilestone(before)),
              after: this.toJson(view),
            },
          },
        }),
        tx.outboxEvent.create({
          data: {
            organizationId,
            eventType: "milestone.updated",
            aggregateType: "milestone",
            aggregateId: milestoneId,
            payload: this.toJson(view),
          },
        }),
      ]);
      return view;
    });
  }

  async removeMilestone(
    organizationId: string,
    actorId: string,
    milestoneId: string,
  ) {
    const before = await this.prisma.milestone.findFirst({
      where: { id: milestoneId, organizationId },
    });
    if (!before) {
      throw new NotFoundException({
        code: "MILESTONE_NOT_FOUND",
        message: "Milestone không tồn tại trong tổ chức hiện tại",
      });
    }

    await this.prisma.$transaction([
      this.prisma.milestone.delete({ where: { id: milestoneId } }),
      this.prisma.auditLog.create({
        data: {
          organizationId,
          actorType: ActorType.USER,
          actorId,
          actionType: "milestone.deleted",
          entityType: "milestone",
          entityId: milestoneId,
          payload: {
            before: this.toJson(this.presentMilestone(before)),
          },
        },
      }),
      this.prisma.outboxEvent.create({
        data: {
          organizationId,
          eventType: "milestone.deleted",
          aggregateType: "milestone",
          aggregateId: milestoneId,
          payload: { milestoneId, projectId: before.projectId },
        },
      }),
    ]);
    return { id: milestoneId, deleted: true };
  }

  private async presentWithStats(
    row: ProjectRow,
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    const taskGroups = await db.task.groupBy({
      by: ["status"],
      where: {
        organizationId: row.organizationId,
        projectId: row.id,
        deletedAt: null,
      },
      _count: { _all: true },
    });

    let total = 0;
    let done = 0;
    for (const group of taskGroups) {
      total += group._count._all;
      if (group.status === TaskStatus.DONE) done += group._count._all;
    }

    const computedProgress =
      total === 0 ? row.progress : Math.round((done / total) * 100);
    const health = this.deriveHealth(row, computedProgress, total, done);

    return {
      id: row.id,
      organizationId: row.organizationId,
      name: row.name,
      description: row.description,
      status: row.status,
      health,
      progress: computedProgress,
      startAt: row.startAt,
      dueAt: row.dueAt,
      department: row.department,
      owner: row.owner,
      milestones: row.milestones.map((item) => this.presentMilestone(item)),
      taskStats: {
        total,
        done,
        open: total - done,
      },
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private presentMilestone(item: {
    id: string;
    organizationId: string;
    projectId: string;
    title: string;
    dueAt: Date;
    doneAt: Date | null;
    position: number;
    createdAt: Date;
    updatedAt: Date;
    tasks?: Array<{ status: TaskStatus }>;
  }) {
    return {
      id: item.id,
      organizationId: item.organizationId,
      projectId: item.projectId,
      taskCount: item.tasks?.length ?? 0,
      doneTaskCount:
        item.tasks?.filter((task) => task.status === TaskStatus.DONE).length ?? 0,
      title: item.title,
      dueAt: item.dueAt,
      doneAt: item.doneAt,
      position: item.position,
      isDone: Boolean(item.doneAt),
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    };
  }

  private deriveHealth(
    row: ProjectRow,
    progress: number,
    totalTasks: number,
    doneTasks: number,
  ): ProjectHealth {
    if (row.status === ProjectStatus.DONE) return ProjectHealth.ON_TRACK;
    if (row.status === ProjectStatus.PAUSED) return ProjectHealth.RISK;

    const now = Date.now();
    if (row.dueAt && row.dueAt.getTime() < now && progress < 100) {
      return ProjectHealth.LATE;
    }
    if (totalTasks > 0 && doneTasks < totalTasks && progress < 40) {
      return ProjectHealth.RISK;
    }
    if (row.health === ProjectHealth.LATE || row.health === ProjectHealth.RISK) {
      return row.health;
    }
    return ProjectHealth.ON_TRACK;
  }

  private async assertProject(organizationId: string, projectId: string) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, organizationId, deletedAt: null },
      select: { id: true },
    });
    if (!project) this.throwNotFound();
  }

  private async assertActiveMember(organizationId: string, userId: string) {
    const membership = await this.prisma.organizationMember.findUnique({
      where: {
        organizationId_userId: { organizationId, userId },
      },
      select: { status: true },
    });
    if (!membership || membership.status !== MembershipStatus.ACTIVE) {
      throw new BadRequestException({
        code: "INVALID_OWNER",
        message: "Owner phải là thành viên đang hoạt động trong tổ chức",
      });
    }
  }

  private async assertDepartment(
    organizationId: string,
    departmentId: string,
  ) {
    const department = await this.prisma.department.findFirst({
      where: { id: departmentId, organizationId },
      select: { id: true },
    });
    if (!department) {
      throw new BadRequestException({
        code: "INVALID_DEPARTMENT",
        message: "Phòng ban không tồn tại trong tổ chức hiện tại",
      });
    }
  }

  private hashRequest(dto: CreateProjectDto) {
    return createHash("sha256").update(JSON.stringify(dto)).digest("hex");
  }

  private toJson(value: unknown): Prisma.InputJsonValue {
    return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
  }

  private throwNotFound(): never {
    throw new NotFoundException({
      code: "PROJECT_NOT_FOUND",
      message: "Dự án không tồn tại hoặc không thuộc tổ chức hiện tại",
    });
  }
}
