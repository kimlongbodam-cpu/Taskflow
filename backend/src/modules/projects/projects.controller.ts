import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { OrganizationRole } from "@prisma/client";
import { CurrentOrganization } from "@/common/decorators/current-organization.decorator";
import { CurrentUser } from "@/common/decorators/current-user.decorator";
import { Roles } from "@/common/decorators/roles.decorator";
import { OrganizationContextGuard } from "@/common/guards/organization-context.guard";
import { RolesGuard } from "@/common/guards/roles.guard";
import { JwtAuthGuard } from "@/platform/auth/jwt-auth.guard";
import { CreateMilestoneDto } from "./dto/create-milestone.dto";
import { CreateProjectDto } from "./dto/create-project.dto";
import { ListProjectsQuery } from "./dto/list-projects.query";
import { UpdateMilestoneDto } from "./dto/update-milestone.dto";
import { UpdateProjectDto } from "./dto/update-project.dto";
import { ProjectsService } from "./projects.service";

@Controller()
@UseGuards(JwtAuthGuard, OrganizationContextGuard, RolesGuard)
export class ProjectsController {
  constructor(private readonly projectsService: ProjectsService) {}

  @Get("projects")
  list(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @Query() query: ListProjectsQuery,
  ) {
    return this.projectsService.list(organization.id, query);
  }

  @Get("projects/:projectId")
  get(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @Param("projectId", new ParseUUIDPipe()) projectId: string,
  ) {
    return this.projectsService.get(organization.id, projectId);
  }

  @Post("projects")
  @Roles(OrganizationRole.ADMIN, OrganizationRole.MANAGER)
  create(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() dto: CreateProjectDto,
  ) {
    return this.projectsService.create(
      organization.id,
      user.id,
      idempotencyKey,
      dto,
    );
  }

  @Patch("projects/:projectId")
  @Roles(OrganizationRole.ADMIN, OrganizationRole.MANAGER)
  update(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Param("projectId", new ParseUUIDPipe()) projectId: string,
    @Body() dto: UpdateProjectDto,
  ) {
    return this.projectsService.update(
      organization.id,
      user.id,
      projectId,
      dto,
    );
  }

  @Delete("projects/:projectId")
  @Roles(OrganizationRole.ADMIN, OrganizationRole.MANAGER)
  remove(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Param("projectId", new ParseUUIDPipe()) projectId: string,
  ) {
    return this.projectsService.remove(organization.id, user.id, projectId);
  }

  @Get("projects/:projectId/milestones")
  listMilestones(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @Param("projectId", new ParseUUIDPipe()) projectId: string,
  ) {
    return this.projectsService.listMilestones(organization.id, projectId);
  }

  @Post("projects/:projectId/milestones/auto")
  @Roles(OrganizationRole.ADMIN, OrganizationRole.MANAGER)
  autoCreateMilestones(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Param("projectId", new ParseUUIDPipe()) projectId: string,
  ) {
    return this.projectsService.autoCreateMilestones(
      organization.id,
      user.id,
      projectId,
    );
  }

  @Post("projects/:projectId/milestones")
  @Roles(OrganizationRole.ADMIN, OrganizationRole.MANAGER)
  createMilestone(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Param("projectId", new ParseUUIDPipe()) projectId: string,
    @Body() dto: CreateMilestoneDto,
  ) {
    return this.projectsService.createMilestone(
      organization.id,
      user.id,
      projectId,
      dto,
    );
  }

  @Patch("milestones/:milestoneId")
  @Roles(OrganizationRole.ADMIN, OrganizationRole.MANAGER)
  updateMilestone(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Param("milestoneId", new ParseUUIDPipe()) milestoneId: string,
    @Body() dto: UpdateMilestoneDto,
  ) {
    return this.projectsService.updateMilestone(
      organization.id,
      user.id,
      milestoneId,
      dto,
    );
  }

  @Delete("milestones/:milestoneId")
  @Roles(OrganizationRole.ADMIN, OrganizationRole.MANAGER)
  removeMilestone(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Param("milestoneId", new ParseUUIDPipe()) milestoneId: string,
  ) {
    return this.projectsService.removeMilestone(
      organization.id,
      user.id,
      milestoneId,
    );
  }
}
