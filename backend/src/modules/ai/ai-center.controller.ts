import { Controller, Get, UseGuards } from "@nestjs/common";
import { CurrentOrganization } from "@/common/decorators/current-organization.decorator";
import { OrganizationContextGuard } from "@/common/guards/organization-context.guard";
import { RolesGuard } from "@/common/guards/roles.guard";
import { JwtAuthGuard } from "@/platform/auth/jwt-auth.guard";
import { AiCenterService } from "./ai-center.service";

@Controller("ai")
@UseGuards(JwtAuthGuard, OrganizationContextGuard, RolesGuard)
export class AiCenterController {
  constructor(private readonly aiCenterService: AiCenterService) {}

  @Get("center")
  overview(
    @CurrentOrganization() organization: Express.OrganizationContext,
  ) {
    return this.aiCenterService.getOverview(organization.id);
  }
}
