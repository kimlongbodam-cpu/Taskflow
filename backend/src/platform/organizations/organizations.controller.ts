import {
  Body,
  Controller,
  Get,
  Patch,
  UseGuards,
} from "@nestjs/common";
import { MembershipStatus, OrganizationRole } from "@prisma/client";
import { IsOptional, IsString, MaxLength, MinLength } from "class-validator";
import { CurrentOrganization } from "@/common/decorators/current-organization.decorator";
import { CurrentUser } from "@/common/decorators/current-user.decorator";
import { Roles } from "@/common/decorators/roles.decorator";
import { OrganizationContextGuard } from "@/common/guards/organization-context.guard";
import { RolesGuard } from "@/common/guards/roles.guard";
import { JwtAuthGuard } from "@/platform/auth/jwt-auth.guard";
import { PrismaService } from "@/platform/database/prisma.service";

class UpdateOrganizationDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  timezone?: string;
}

@Controller()
@UseGuards(JwtAuthGuard)
export class OrganizationsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get("me")
  async me(@CurrentUser() user: Express.AuthUser) {
    const memberships = await this.prisma.organizationMember.findMany({
      where: { userId: user.id },
      select: {
        role: true,
        status: true,
        joinedAt: true,
        organization: {
          select: {
            id: true,
            name: true,
            slug: true,
            timezone: true,
            status: true,
          },
        },
      },
      orderBy: { createdAt: "asc" },
    });
    return { ...user, memberships };
  }

  @Get("organizations")
  async organizations(@CurrentUser() user: Express.AuthUser) {
    return this.prisma.organizationMember.findMany({
      where: { userId: user.id, status: MembershipStatus.ACTIVE },
      select: {
        role: true,
        organization: {
          select: {
            id: true,
            name: true,
            slug: true,
            timezone: true,
          },
        },
      },
    });
  }

  @Get("organization")
  @UseGuards(OrganizationContextGuard)
  async currentOrganization(
    @CurrentOrganization() organization: Express.OrganizationContext,
  ) {
    const row = await this.prisma.organization.findUniqueOrThrow({
      where: { id: organization.id },
      select: {
        id: true,
        name: true,
        slug: true,
        timezone: true,
        status: true,
        createdAt: true,
      },
    });
    return { ...row, role: organization.role };
  }

  @Patch("organization")
  @UseGuards(OrganizationContextGuard, RolesGuard)
  @Roles(OrganizationRole.ADMIN)
  async updateCurrentOrganization(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @Body() dto: UpdateOrganizationDto,
  ) {
    return this.prisma.organization.update({
      where: { id: organization.id },
      data: {
        name: dto.name?.trim(),
        timezone: dto.timezone?.trim(),
      },
      select: {
        id: true,
        name: true,
        slug: true,
        timezone: true,
        status: true,
      },
    });
  }
}
