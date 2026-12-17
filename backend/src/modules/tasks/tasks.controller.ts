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
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { OrganizationRole } from "@prisma/client";
import type { Response } from "express";
import { createReadStream } from "node:fs";
import { memoryStorage } from "multer";
import { CurrentOrganization } from "@/common/decorators/current-organization.decorator";
import { CurrentUser } from "@/common/decorators/current-user.decorator";
import { Roles } from "@/common/decorators/roles.decorator";
import { OrganizationContextGuard } from "@/common/guards/organization-context.guard";
import { RolesGuard } from "@/common/guards/roles.guard";
import { JwtAuthGuard } from "@/platform/auth/jwt-auth.guard";
import { CreateTaskDto } from "./dto/create-task.dto";
import {
  AddLinkAttachmentDto,
  CreateChecklistItemDto,
  CreateCommentDto,
  CreateLabelDto,
  SetTaskLabelsDto,
  UpdateChecklistItemDto,
} from "./dto/task-extras.dto";
import { ListTasksQuery } from "./dto/list-tasks.query";
import { UpdateTaskDto } from "./dto/update-task.dto";
import { TaskExtrasService } from "./task-extras.service";
import { TasksService } from "./tasks.service";

@Controller("tasks")
@UseGuards(JwtAuthGuard, OrganizationContextGuard, RolesGuard)
export class TasksController {
  constructor(
    private readonly tasksService: TasksService,
    private readonly extras: TaskExtrasService,
  ) {}

  @Get()
  list(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @Query() query: ListTasksQuery,
  ) {
    return this.tasksService.list(organization.id, query);
  }

  // ── Labels (org-level) — before :taskId ──────────────────
  @Get("meta/labels")
  async listLabels(
    @CurrentOrganization() organization: Express.OrganizationContext,
  ) {
    await this.extras.ensureDefaultLabels(organization.id);
    return this.extras.listLabels(organization.id);
  }

  @Post("meta/labels")
  @Roles(OrganizationRole.ADMIN, OrganizationRole.MANAGER)
  createLabel(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @Body() dto: CreateLabelDto,
  ) {
    return this.extras.createLabel(organization.id, dto);
  }

  @Get("attachments/:attachmentId/download")
  async downloadAttachment(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @Param("attachmentId", new ParseUUIDPipe()) attachmentId: string,
    @Res() res: Response,
  ) {
    const file = await this.extras.getAttachmentFile(
      organization.id,
      attachmentId,
    );
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${encodeURIComponent(file.fileName)}"`,
    );
    createReadStream(file.storagePath).pipe(res);
  }

  @Get(":taskId")
  get(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @Param("taskId", new ParseUUIDPipe()) taskId: string,
  ) {
    return this.tasksService.get(organization.id, taskId);
  }

  @Post()
  @Roles(OrganizationRole.ADMIN, OrganizationRole.MANAGER)
  create(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() dto: CreateTaskDto,
  ) {
    return this.tasksService.create(
      organization.id,
      user.id,
      idempotencyKey,
      dto,
    );
  }

  @Patch(":taskId")
  update(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Param("taskId", new ParseUUIDPipe()) taskId: string,
    @Body() dto: UpdateTaskDto,
  ) {
    return this.tasksService.update(organization.id, user.id, taskId, dto);
  }

  @Delete(":taskId")
  @Roles(OrganizationRole.ADMIN, OrganizationRole.MANAGER)
  remove(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Param("taskId", new ParseUUIDPipe()) taskId: string,
  ) {
    return this.tasksService.remove(organization.id, user.id, taskId);
  }

  // ── Checklist ────────────────────────────────────────────
  @Post(":taskId/checklist")
  addChecklist(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @Param("taskId", new ParseUUIDPipe()) taskId: string,
    @Body() dto: CreateChecklistItemDto,
  ) {
    return this.extras.addChecklistItem(organization.id, taskId, dto);
  }

  @Patch(":taskId/checklist/:itemId")
  updateChecklist(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @Param("taskId", new ParseUUIDPipe()) taskId: string,
    @Param("itemId", new ParseUUIDPipe()) itemId: string,
    @Body() dto: UpdateChecklistItemDto,
  ) {
    return this.extras.updateChecklistItem(
      organization.id,
      taskId,
      itemId,
      dto,
    );
  }

  @Delete(":taskId/checklist/:itemId")
  deleteChecklist(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @Param("taskId", new ParseUUIDPipe()) taskId: string,
    @Param("itemId", new ParseUUIDPipe()) itemId: string,
  ) {
    return this.extras.deleteChecklistItem(organization.id, taskId, itemId);
  }

  // ── Labels on task ───────────────────────────────────────
  @Post(":taskId/labels")
  setLabels(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @Param("taskId", new ParseUUIDPipe()) taskId: string,
    @Body() dto: SetTaskLabelsDto,
  ) {
    return this.extras.setTaskLabels(organization.id, taskId, dto);
  }

  // ── Comments ─────────────────────────────────────────────
  @Get(":taskId/comments")
  listComments(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @Param("taskId", new ParseUUIDPipe()) taskId: string,
  ) {
    return this.extras.listComments(organization.id, taskId);
  }

  @Post(":taskId/comments")
  addComment(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Param("taskId", new ParseUUIDPipe()) taskId: string,
    @Body() dto: CreateCommentDto,
  ) {
    return this.extras.addComment(organization.id, taskId, user.id, dto);
  }

  // ── Attachments ──────────────────────────────────────────
  @Get(":taskId/attachments")
  listAttachments(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @Param("taskId", new ParseUUIDPipe()) taskId: string,
  ) {
    return this.extras.listAttachments(organization.id, taskId);
  }

  @Post(":taskId/attachments")
  @UseInterceptors(
    FileInterceptor("file", {
      storage: memoryStorage(),
      limits: { fileSize: 8 * 1024 * 1024 },
    }),
  )
  uploadAttachment(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Param("taskId", new ParseUUIDPipe()) taskId: string,
    @UploadedFile()
    file: {
      originalname: string;
      mimetype: string;
      size: number;
      buffer: Buffer;
    },
  ) {
    return this.extras.uploadAttachment(organization.id, taskId, user.id, file);
  }

  @Post(":taskId/attachments/link")
  addLinkAttachment(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Param("taskId", new ParseUUIDPipe()) taskId: string,
    @Body() dto: AddLinkAttachmentDto,
  ) {
    return this.extras.addLinkAttachment(organization.id, taskId, user.id, dto);
  }

  @Delete(":taskId/attachments/:attachmentId")
  deleteAttachment(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @Param("taskId", new ParseUUIDPipe()) taskId: string,
    @Param("attachmentId", new ParseUUIDPipe()) attachmentId: string,
  ) {
    return this.extras.deleteAttachment(
      organization.id,
      taskId,
      attachmentId,
    );
  }
}
