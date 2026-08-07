import { Body, Controller, Get, Post, UseGuards } from "@nestjs/common";
import { CurrentOrganization } from "@/common/decorators/current-organization.decorator";
import { CurrentUser } from "@/common/decorators/current-user.decorator";
import { OrganizationContextGuard } from "@/common/guards/organization-context.guard";
import { RolesGuard } from "@/common/guards/roles.guard";
import { JwtAuthGuard } from "@/platform/auth/jwt-auth.guard";
import { DecideDraftDto } from "./dto/decide-draft.dto";
import { ReportsService } from "./reports.service";

@Controller("reports")
@UseGuards(JwtAuthGuard, OrganizationContextGuard, RolesGuard)
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get("summary")
  summary(
    @CurrentOrganization() organization: Express.OrganizationContext,
  ) {
    return this.reportsService.getSummary(organization.id);
  }

  @Get("draft/latest")
  latestDraft(
    @CurrentOrganization() organization: Express.OrganizationContext,
  ) {
    return this.reportsService.latestDraft(organization.id);
  }

  @Post("draft")
  generateDraft(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
  ) {
    return this.reportsService.generateDraft(organization.id, user.id);
  }

  @Post("draft/decide")
  decideDraft(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Body() dto: DecideDraftDto,
  ) {
    return this.reportsService.decideDraft(
      organization.id,
      user.id,
      dto.draftId,
      dto.decision,
    );
  }
}
