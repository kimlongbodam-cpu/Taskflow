import { Controller, Get, Query, UseGuards } from "@nestjs/common";
import { CurrentOrganization } from "@/common/decorators/current-organization.decorator";
import { CurrentUser } from "@/common/decorators/current-user.decorator";
import { OrganizationContextGuard } from "@/common/guards/organization-context.guard";
import { RolesGuard } from "@/common/guards/roles.guard";
import { JwtAuthGuard } from "@/platform/auth/jwt-auth.guard";
import { RemindersService } from "./reminders.service";

@Controller("reminders")
@UseGuards(JwtAuthGuard, OrganizationContextGuard, RolesGuard)
export class RemindersController {
  constructor(private readonly remindersService: RemindersService) {}

  @Get()
  list(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Query("limit") limit?: string,
  ) {
    const take = Math.min(Math.max(Number(limit) || 30, 1), 100);
    return this.remindersService.listForUser(
      organization.id,
      user.id,
      take,
    );
  }
}
