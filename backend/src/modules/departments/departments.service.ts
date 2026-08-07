import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { ActorType, MembershipStatus, Prisma } from "@prisma/client";
import { PrismaService } from "@/platform/database/prisma.service";
import { CreateDepartmentDto } from "./dto/create-department.dto";
import { UpdateDepartmentDto } from "./dto/update-department.dto";

const departmentInclude = {
  manager: {
    select: { id: true, name: true, email: true, avatar: true },
  },
  parent: {
    select: { id: true, name: true },
  },
  _count: {
    select: {
      projects: true,
      tasks: true,
      children: true,
    },
  },
} satisfies Prisma.DepartmentInclude;

@Injectable()
export class DepartmentsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(organizationId: string) {
    const rows = await this.prisma.department.findMany({
      where: { organizationId },
      include: departmentInclude,
      orderBy: { name: "asc" },
    });
    return rows.map((row) => this.present(row));
  }

  async create(
    organizationId: string,
    actorId: string,
    dto: CreateDepartmentDto,
  ) {
    if (dto.parentId) {
      await this.assertDepartment(organizationId, dto.parentId);
    }
    if (dto.managerId) {
      await this.assertActiveMember(organizationId, dto.managerId);
    }

    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const department = await tx.department.create({
          data: {
            organizationId,
            name: dto.name.trim(),
            parentId: dto.parentId,
            managerId: dto.managerId,
          },
          include: departmentInclude,
        });
        await tx.auditLog.create({
          data: {
            organizationId,
            actorType: ActorType.USER,
            actorId,
            actionType: "department.created",
            entityType: "department",
            entityId: department.id,
            payload: { after: this.present(department) },
          },
        });
        return department;
      });
      return this.present(row);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new ConflictException({
          code: "DEPARTMENT_NAME_EXISTS",
          message: "Tên phòng ban đã tồn tại trong tổ chức",
        });
      }
      throw error;
    }
  }

  async update(
    organizationId: string,
    actorId: string,
    departmentId: string,
    dto: UpdateDepartmentDto,
  ) {
    const before = await this.prisma.department.findFirst({
      where: { id: departmentId, organizationId },
      include: departmentInclude,
    });
    if (!before) this.throwNotFound();

    if (dto.parentId) {
      if (dto.parentId === departmentId) {
        throw new BadRequestException({
          code: "INVALID_PARENT",
          message: "Phòng ban không thể là cha của chính nó",
        });
      }
      await this.assertDepartment(organizationId, dto.parentId);
    }
    if (dto.managerId) {
      await this.assertActiveMember(organizationId, dto.managerId);
    }

    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const department = await tx.department.update({
          where: { id: departmentId },
          data: {
            name: dto.name?.trim(),
            parentId:
              dto.parentId === undefined ? undefined : dto.parentId,
            managerId:
              dto.managerId === undefined ? undefined : dto.managerId,
          },
          include: departmentInclude,
        });
        await tx.auditLog.create({
          data: {
            organizationId,
            actorType: ActorType.USER,
            actorId,
            actionType: "department.updated",
            entityType: "department",
            entityId: departmentId,
            payload: {
              before: this.present(before),
              after: this.present(department),
            },
          },
        });
        return department;
      });
      return this.present(row);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new ConflictException({
          code: "DEPARTMENT_NAME_EXISTS",
          message: "Tên phòng ban đã tồn tại trong tổ chức",
        });
      }
      throw error;
    }
  }

  async remove(organizationId: string, actorId: string, departmentId: string) {
    const before = await this.prisma.department.findFirst({
      where: { id: departmentId, organizationId },
      include: departmentInclude,
    });
    if (!before) this.throwNotFound();

    if (
      before._count.projects > 0 ||
      before._count.tasks > 0 ||
      before._count.children > 0
    ) {
      throw new BadRequestException({
        code: "DEPARTMENT_IN_USE",
        message:
          "Không xóa được: phòng ban còn dự án, task hoặc phòng ban con",
      });
    }

    await this.prisma.$transaction([
      this.prisma.department.delete({ where: { id: departmentId } }),
      this.prisma.auditLog.create({
        data: {
          organizationId,
          actorType: ActorType.USER,
          actorId,
          actionType: "department.deleted",
          entityType: "department",
          entityId: departmentId,
          payload: { before: this.present(before) },
        },
      }),
    ]);
    return { id: departmentId, deleted: true };
  }

  private present(
    row: Prisma.DepartmentGetPayload<{ include: typeof departmentInclude }>,
  ) {
    return {
      id: row.id,
      organizationId: row.organizationId,
      name: row.name,
      parentId: row.parentId,
      parent: row.parent,
      managerId: row.managerId,
      manager: row.manager,
      projectCount: row._count.projects,
      taskCount: row._count.tasks,
      childCount: row._count.children,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private async assertDepartment(organizationId: string, departmentId: string) {
    const found = await this.prisma.department.findFirst({
      where: { id: departmentId, organizationId },
      select: { id: true },
    });
    if (!found) {
      throw new BadRequestException({
        code: "INVALID_DEPARTMENT",
        message: "Phòng ban cha không tồn tại",
      });
    }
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
        code: "INVALID_MANAGER",
        message: "Manager phải là thành viên đang hoạt động",
      });
    }
  }

  private throwNotFound(): never {
    throw new NotFoundException({
      code: "DEPARTMENT_NOT_FOUND",
      message: "Phòng ban không tồn tại trong tổ chức hiện tại",
    });
  }
}
