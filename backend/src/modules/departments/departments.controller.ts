import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import { OrganizationRole } from "@prisma/client";
import { CurrentOrganization } from "@/common/decorators/current-organization.decorator";
import { CurrentUser } from "@/common/decorators/current-user.decorator";
import { Roles } from "@/common/decorators/roles.decorator";
import { OrganizationContextGuard } from "@/common/guards/organization-context.guard";
import { RolesGuard } from "@/common/guards/roles.guard";
import { JwtAuthGuard } from "@/platform/auth/jwt-auth.guard";
import { CreateDepartmentDto } from "./dto/create-department.dto";
import { UpdateDepartmentDto } from "./dto/update-department.dto";
import { DepartmentsService } from "./departments.service";

@Controller("departments")
@UseGuards(JwtAuthGuard, OrganizationContextGuard, RolesGuard)
export class DepartmentsController {
  constructor(private readonly departmentsService: DepartmentsService) {}

  @Get()
  list(@CurrentOrganization() organization: Express.OrganizationContext) {
    return this.departmentsService.list(organization.id);
  }

  @Post()
  @Roles(OrganizationRole.ADMIN, OrganizationRole.MANAGER)
  create(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Body() dto: CreateDepartmentDto,
  ) {
    return this.departmentsService.create(organization.id, user.id, dto);
  }

  @Patch(":departmentId")
  @Roles(OrganizationRole.ADMIN, OrganizationRole.MANAGER)
  update(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Param("departmentId", new ParseUUIDPipe()) departmentId: string,
    @Body() dto: UpdateDepartmentDto,
  ) {
    return this.departmentsService.update(
      organization.id,
      user.id,
      departmentId,
      dto,
    );
  }

  @Delete(":departmentId")
  @Roles(OrganizationRole.ADMIN)
  remove(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Param("departmentId", new ParseUUIDPipe()) departmentId: string,
  ) {
    return this.departmentsService.remove(
      organization.id,
      user.id,
      departmentId,
    );
  }
}
