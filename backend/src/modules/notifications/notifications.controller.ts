import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { CurrentOrganization } from "@/common/decorators/current-organization.decorator";
import { CurrentUser } from "@/common/decorators/current-user.decorator";
import { OrganizationContextGuard } from "@/common/guards/organization-context.guard";
import { RolesGuard } from "@/common/guards/roles.guard";
import { JwtAuthGuard } from "@/platform/auth/jwt-auth.guard";
import { NotificationsService } from "./notifications.service";

@Controller("notifications")
@UseGuards(JwtAuthGuard, OrganizationContextGuard, RolesGuard)
export class NotificationsController {
  constructor(
    private readonly notificationsService: NotificationsService,
  ) {}

  @Get()
  list(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Query("limit") limit?: string,
  ) {
    const take = Math.min(Math.max(Number(limit) || 30, 1), 100);
    return this.notificationsService.list(
      organization.id,
      user.id,
      take,
    );
  }

  @Post("read-all")
  markAllRead(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
  ) {
    return this.notificationsService.markAllRead(
      organization.id,
      user.id,
    );
  }

  @Post(":notificationId/read")
  markRead(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Param("notificationId", new ParseUUIDPipe()) notificationId: string,
  ) {
    return this.notificationsService.markRead(
      organization.id,
      user.id,
      notificationId,
    );
  }
}
