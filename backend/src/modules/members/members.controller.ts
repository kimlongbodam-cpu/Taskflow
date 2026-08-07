import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { MembershipStatus, OrganizationRole } from "@prisma/client";
import { CurrentOrganization } from "@/common/decorators/current-organization.decorator";
import { CurrentUser } from "@/common/decorators/current-user.decorator";
import { Roles } from "@/common/decorators/roles.decorator";
import { OrganizationContextGuard } from "@/common/guards/organization-context.guard";
import { RolesGuard } from "@/common/guards/roles.guard";
import { JwtAuthGuard } from "@/platform/auth/jwt-auth.guard";
import { InviteMemberDto } from "./dto/invite-member.dto";
import { UpdateMemberDto } from "./dto/update-member.dto";
import { MembersService } from "./members.service";

@Controller("members")
@UseGuards(JwtAuthGuard, OrganizationContextGuard, RolesGuard)
export class MembersController {
  constructor(private readonly membersService: MembersService) {}

  @Get()
  list(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @Query("status") status?: MembershipStatus,
  ) {
    return this.membersService.list(organization.id, status);
  }

  @Post()
  @Roles(OrganizationRole.ADMIN, OrganizationRole.MANAGER)
  invite(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Body() dto: InviteMemberDto,
  ) {
    return this.membersService.invite(
      organization.id,
      user.id,
      organization.role,
      dto,
    );
  }

  @Patch(":userId")
  @Roles(OrganizationRole.ADMIN)
  update(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Param("userId", new ParseUUIDPipe()) userId: string,
    @Body() dto: UpdateMemberDto,
  ) {
    return this.membersService.update(
      organization.id,
      user.id,
      organization.role,
      userId,
      dto,
    );
  }
}
