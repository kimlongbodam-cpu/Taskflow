import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { MembershipStatus } from "@prisma/client";
import type { Request } from "express";
import { PrismaService } from "@/platform/database/prisma.service";

@Injectable()
export class OrganizationContextGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<Request>();
    const organizationId = request.header("X-Organization-Id")?.trim();
    const userId = request.user?.id;

    if (!organizationId) {
      throw new BadRequestException({
        code: "ORGANIZATION_REQUIRED",
        message: "Thiếu header X-Organization-Id",
      });
    }

    if (!userId) {
      throw new UnauthorizedException({
        code: "AUTHENTICATION_REQUIRED",
        message: "Bạn cần đăng nhập để tiếp tục",
      });
    }

    const membership = await this.prisma.organizationMember.findUnique({
      where: {
        organizationId_userId: {
          organizationId,
          userId,
        },
      },
      select: {
        role: true,
        status: true,
        organization: {
          select: { id: true, status: true },
        },
      },
    });

    if (
      !membership ||
      membership.status !== MembershipStatus.ACTIVE ||
      membership.organization.status !== "ACTIVE"
    ) {
      throw new ForbiddenException({
        code: "ORGANIZATION_ACCESS_DENIED",
        message: "Bạn không có quyền truy cập tổ chức này",
      });
    }

    request.organization = {
      id: membership.organization.id,
      role: membership.role,
      membershipStatus: membership.status,
    };
    return true;
  }
}
