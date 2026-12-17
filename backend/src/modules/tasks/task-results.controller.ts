import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { memoryStorage } from "multer";
import { CurrentOrganization } from "@/common/decorators/current-organization.decorator";
import { CurrentUser } from "@/common/decorators/current-user.decorator";
import { OrganizationContextGuard } from "@/common/guards/organization-context.guard";
import { RolesGuard } from "@/common/guards/roles.guard";
import { JwtAuthGuard } from "@/platform/auth/jwt-auth.guard";
import { TaskResultDto } from "./dto/task-result.dto";
import { TaskResultsService } from "./task-results.service";

@Controller()
@UseGuards(JwtAuthGuard, OrganizationContextGuard, RolesGuard)
export class TaskResultsController {
  constructor(private readonly results: TaskResultsService) {}

  @Get("projects/:projectId/results")
  listForProject(
    @CurrentOrganization() org: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Param("projectId", new ParseUUIDPipe()) projectId: string,
  ) {
    return this.results.listForProject(org.id, projectId, { userId: user.id, role: org.role });
  }

  @Get("tasks/:taskId/results")
  list(
    @CurrentOrganization() org: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Param("taskId", new ParseUUIDPipe()) taskId: string,
  ) {
    return this.results.listForTask(org.id, taskId, { userId: user.id, role: org.role });
  }

  @Post("tasks/:taskId/results")
  create(
    @CurrentOrganization() org: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Param("taskId", new ParseUUIDPipe()) taskId: string,
    @Body() dto: TaskResultDto,
  ) {
    return this.results.create(org.id, taskId, { userId: user.id, role: org.role }, dto);
  }

  @Patch("tasks/:taskId/results/:resultId")
  update(
    @CurrentOrganization() org: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Param("taskId", new ParseUUIDPipe()) taskId: string,
    @Param("resultId", new ParseUUIDPipe()) resultId: string,
    @Body() dto: TaskResultDto,
  ) {
    return this.results.update(org.id, taskId, resultId, { userId: user.id, role: org.role }, dto);
  }

  @Delete("tasks/:taskId/results/:resultId")
  remove(
    @CurrentOrganization() org: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Param("taskId", new ParseUUIDPipe()) taskId: string,
    @Param("resultId", new ParseUUIDPipe()) resultId: string,
  ) {
    return this.results.remove(org.id, taskId, resultId, { userId: user.id, role: org.role });
  }

  @Post("tasks/:taskId/results/:resultId/files")
  @UseInterceptors(FileInterceptor("file", { storage: memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } }))
  addFile(
    @CurrentOrganization() org: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Param("taskId", new ParseUUIDPipe()) taskId: string,
    @Param("resultId", new ParseUUIDPipe()) resultId: string,
    @UploadedFile() file: { originalname: string; mimetype: string; size: number; buffer: Buffer },
  ) {
    return this.results.addFile(org.id, taskId, resultId, { userId: user.id, role: org.role }, file);
  }
}
