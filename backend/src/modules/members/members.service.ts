import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  ActorType,
  MembershipStatus,
  OrganizationRole,
  UserStatus,
} from "@prisma/client";
import * as bcrypt from "bcrypt";
import { randomBytes } from "node:crypto";
import { PrismaService } from "@/platform/database/prisma.service";
import { InviteMemberDto } from "./dto/invite-member.dto";
import { UpdateMemberDto } from "./dto/update-member.dto";

@Injectable()
export class MembersService {
  constructor(private readonly prisma: PrismaService) {}

  async list(organizationId: string, status?: MembershipStatus) {
    const rows = await this.prisma.organizationMember.findMany({
      where: {
        organizationId,
        ...(status ? { status } : {}),
      },
      select: {
        role: true,
        status: true,
        joinedAt: true,
        createdAt: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            avatar: true,
            status: true,
          },
        },
      },
      orderBy: { createdAt: "asc" },
    });

    return rows.map((row) => ({
      id: row.user.id,
      name: row.user.name,
      email: row.user.email,
      avatar: row.user.avatar,
      userStatus: row.user.status,
      role: row.role,
      status: row.status,
      joinedAt: row.joinedAt,
      createdAt: row.createdAt,
    }));
  }

  async invite(
    organizationId: string,
    actorId: string,
    actorRole: OrganizationRole,
    dto: InviteMemberDto,
  ) {
    if (
      actorRole !== OrganizationRole.ADMIN &&
      actorRole !== OrganizationRole.MANAGER
    ) {
      throw new ForbiddenException({
        code: "ROLE_REQUIRED",
        message: "Chỉ Admin/Manager được mời thành viên",
      });
    }

    const email = dto.email.trim().toLowerCase();
    const name = dto.name.trim();
    const role = dto.role ?? OrganizationRole.MEMBER;

    if (
      actorRole === OrganizationRole.MANAGER &&
      role === OrganizationRole.ADMIN
    ) {
      throw new ForbiddenException({
        code: "CANNOT_ASSIGN_ADMIN",
        message: "Manager không thể gán quyền Admin",
      });
    }

    let temporaryPassword: string | undefined;
    let user = await this.prisma.user.findUnique({ where: { email } });

    if (!user) {
      temporaryPassword = `Tf${randomBytes(4).toString("hex")}@1`;
      const passwordHash = await bcrypt.hash(temporaryPassword, 12);
      user = await this.prisma.user.create({
        data: {
          email,
          name,
          passwordHash,
          status: UserStatus.ACTIVE,
        },
      });
    }

    const existing = await this.prisma.organizationMember.findUnique({
      where: {
        organizationId_userId: {
          organizationId,
          userId: user.id,
        },
      },
    });
    if (existing && existing.status === MembershipStatus.ACTIVE) {
      throw new ConflictException({
        code: "MEMBER_EXISTS",
        message: "Người dùng đã là thành viên tổ chức",
      });
    }

    const membership = await this.prisma.$transaction(async (tx) => {
      const row = await tx.organizationMember.upsert({
        where: {
          organizationId_userId: {
            organizationId,
            userId: user!.id,
          },
        },
        update: {
          role,
          status: MembershipStatus.ACTIVE,
          joinedAt: new Date(),
        },
        create: {
          organizationId,
          userId: user!.id,
          role,
          status: MembershipStatus.ACTIVE,
          joinedAt: new Date(),
        },
      });

      // Ensure name is updated for re-invited existing users if empty-ish
      if (user!.name !== name) {
        await tx.user.update({
          where: { id: user!.id },
          data: { name },
        });
      }

      await tx.auditLog.create({
        data: {
          organizationId,
          actorType: ActorType.USER,
          actorId,
          actionType: "member.invited",
          entityType: "membership",
          entityId: user!.id,
          payload: {
            email,
            role,
            createdUser: Boolean(temporaryPassword),
          },
        },
      });

      return row;
    });

    return {
      id: user.id,
      name,
      email: user.email,
      avatar: user.avatar,
      role: membership.role,
      status: membership.status,
      joinedAt: membership.joinedAt,
      temporaryPassword,
    };
  }

  async update(
    organizationId: string,
    actorId: string,
    actorRole: OrganizationRole,
    targetUserId: string,
    dto: UpdateMemberDto,
  ) {
    if (actorRole !== OrganizationRole.ADMIN) {
      throw new ForbiddenException({
        code: "ROLE_REQUIRED",
        message: "Chỉ Admin được đổi role/trạng thái thành viên",
      });
    }

    if (targetUserId === actorId && dto.status === MembershipStatus.SUSPENDED) {
      throw new BadRequestException({
        code: "CANNOT_SUSPEND_SELF",
        message: "Không thể tự khóa tài khoản của chính mình",
      });
    }

    const existing = await this.prisma.organizationMember.findUnique({
      where: {
        organizationId_userId: {
          organizationId,
          userId: targetUserId,
        },
      },
      include: {
        user: {
          select: { id: true, name: true, email: true, avatar: true },
        },
      },
    });
    if (!existing) {
      throw new NotFoundException({
        code: "MEMBER_NOT_FOUND",
        message: "Thành viên không thuộc tổ chức hiện tại",
      });
    }

    // Prevent removing last admin
    if (
      existing.role === OrganizationRole.ADMIN &&
      (dto.role === OrganizationRole.MEMBER ||
        dto.role === OrganizationRole.MANAGER ||
        dto.status === MembershipStatus.SUSPENDED)
    ) {
      const adminCount = await this.prisma.organizationMember.count({
        where: {
          organizationId,
          role: OrganizationRole.ADMIN,
          status: MembershipStatus.ACTIVE,
        },
      });
      if (adminCount <= 1) {
        throw new BadRequestException({
          code: "LAST_ADMIN",
          message: "Phải còn ít nhất một Admin đang hoạt động",
        });
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.organizationMember.update({
        where: {
          organizationId_userId: {
            organizationId,
            userId: targetUserId,
          },
        },
        data: {
          role: dto.role,
          status: dto.status,
          joinedAt:
            dto.status === MembershipStatus.ACTIVE && !existing.joinedAt
              ? new Date()
              : undefined,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId,
          actorType: ActorType.USER,
          actorId,
          actionType: "member.updated",
          entityType: "membership",
          entityId: targetUserId,
          payload: {
            before: { role: existing.role, status: existing.status },
            after: { role: row.role, status: row.status },
          },
        },
      });
      return row;
    });

    return {
      id: existing.user.id,
      name: existing.user.name,
      email: existing.user.email,
      avatar: existing.user.avatar,
      role: updated.role,
      status: updated.status,
      joinedAt: updated.joinedAt,
    };
  }
}
