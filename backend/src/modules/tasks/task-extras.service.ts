import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { MembershipStatus, Prisma } from "@prisma/client";
import { createWriteStream, existsSync, mkdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { randomUUID } from "node:crypto";
import type { Readable } from "node:stream";
import { PrismaService } from "@/platform/database/prisma.service";
import {
  AddLinkAttachmentDto,
  CreateChecklistItemDto,
  CreateCommentDto,
  CreateLabelDto,
  SetTaskLabelsDto,
  UpdateChecklistItemDto,
} from "./dto/task-extras.dto";

const UPLOAD_ROOT = join(process.cwd(), "uploads");
const MAX_FILE_BYTES = 8 * 1024 * 1024; // 8MB

@Injectable()
export class TaskExtrasService {
  constructor(private readonly prisma: PrismaService) {}

  private async assertTask(organizationId: string, taskId: string) {
    const task = await this.prisma.task.findFirst({
      where: { id: taskId, organizationId, deletedAt: null },
      select: { id: true },
    });
    if (!task) {
      throw new NotFoundException({
        code: "TASK_NOT_FOUND",
        message: "Task không tồn tại trong tổ chức hiện tại",
      });
    }
  }

  // ─── Checklist ───────────────────────────────────────────

  async addChecklistItem(
    organizationId: string,
    taskId: string,
    dto: CreateChecklistItemDto,
  ) {
    await this.assertTask(organizationId, taskId);
    const maxPos = await this.prisma.checklistItem.aggregate({
      where: { organizationId, taskId },
      _max: { position: true },
    });
    const item = await this.prisma.checklistItem.create({
      data: {
        organizationId,
        taskId,
        title: dto.title.trim(),
        position: (maxPos._max.position ?? -1) + 1,
      },
    });
    await this.syncProgressFromChecklist(organizationId, taskId);
    return item;
  }

  async updateChecklistItem(
    organizationId: string,
    taskId: string,
    itemId: string,
    dto: UpdateChecklistItemDto,
  ) {
    await this.assertTask(organizationId, taskId);
    const existing = await this.prisma.checklistItem.findFirst({
      where: { id: itemId, organizationId, taskId },
    });
    if (!existing) {
      throw new NotFoundException({
        code: "CHECKLIST_ITEM_NOT_FOUND",
        message: "Mục checklist không tồn tại",
      });
    }
    const item = await this.prisma.checklistItem.update({
      where: { id: itemId },
      data: {
        ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
        ...(dto.isDone !== undefined ? { isDone: dto.isDone } : {}),
      },
    });
    if (dto.isDone !== undefined) {
      await this.syncProgressFromChecklist(organizationId, taskId);
    }
    return item;
  }

  async deleteChecklistItem(
    organizationId: string,
    taskId: string,
    itemId: string,
  ) {
    await this.assertTask(organizationId, taskId);
    const existing = await this.prisma.checklistItem.findFirst({
      where: { id: itemId, organizationId, taskId },
    });
    if (!existing) {
      throw new NotFoundException({
        code: "CHECKLIST_ITEM_NOT_FOUND",
        message: "Mục checklist không tồn tại",
      });
    }
    await this.prisma.checklistItem.delete({ where: { id: itemId } });
    await this.syncProgressFromChecklist(organizationId, taskId);
    return { id: itemId, deleted: true };
  }

  private async syncProgressFromChecklist(
    organizationId: string,
    taskId: string,
  ) {
    const items = await this.prisma.checklistItem.findMany({
      where: { organizationId, taskId },
      select: { isDone: true },
    });
    if (items.length === 0) return;
    const done = items.filter((i) => i.isDone).length;
    const progress = Math.round((done / items.length) * 100);
    await this.prisma.task.update({
      where: { id: taskId },
      data: { progress },
    });
  }

  // ─── Labels ──────────────────────────────────────────────

  async listLabels(organizationId: string) {
    return this.prisma.label.findMany({
      where: { organizationId },
      orderBy: { name: "asc" },
    });
  }

  async createLabel(organizationId: string, dto: CreateLabelDto) {
    const name = dto.name.trim();
    try {
      return await this.prisma.label.create({
        data: {
          organizationId,
          name,
          color: dto.color ?? "#4f46e5",
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new BadRequestException({
          code: "LABEL_EXISTS",
          message: "Nhãn đã tồn tại trong tổ chức",
        });
      }
      throw error;
    }
  }

  async setTaskLabels(
    organizationId: string,
    taskId: string,
    dto: SetTaskLabelsDto,
  ) {
    await this.assertTask(organizationId, taskId);
    if (dto.labelIds.length > 0) {
      const found = await this.prisma.label.count({
        where: {
          organizationId,
          id: { in: dto.labelIds },
        },
      });
      if (found !== dto.labelIds.length) {
        throw new BadRequestException({
          code: "INVALID_LABEL",
          message: "Một hoặc nhiều nhãn không hợp lệ",
        });
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.taskLabel.deleteMany({ where: { organizationId, taskId } });
      if (dto.labelIds.length) {
        await tx.taskLabel.createMany({
          data: dto.labelIds.map((labelId) => ({
            organizationId,
            taskId,
            labelId,
          })),
        });
      }
    });

    return this.listTaskLabels(organizationId, taskId);
  }

  async listTaskLabels(organizationId: string, taskId: string) {
    const rows = await this.prisma.taskLabel.findMany({
      where: { organizationId, taskId },
      include: {
        label: true,
      },
    });
    return rows.map((r) => r.label);
  }

  // ─── Comments ────────────────────────────────────────────

  async listComments(organizationId: string, taskId: string) {
    await this.assertTask(organizationId, taskId);
    const rows = await this.prisma.taskComment.findMany({
      where: { organizationId, taskId },
      orderBy: { createdAt: "asc" },
      include: {
        author: {
          select: { id: true, name: true, email: true, avatar: true },
        },
      },
    });
    return rows.map((r) => ({
      id: r.id,
      body: r.body,
      mentionedUserIds: r.mentionedUserIds,
      createdAt: r.createdAt,
      author: r.author,
    }));
  }

  async addComment(
    organizationId: string,
    taskId: string,
    authorId: string,
    dto: CreateCommentDto,
  ) {
    await this.assertTask(organizationId, taskId);
    const body = dto.body.trim();
    if (!body) {
      throw new BadRequestException({
        code: "EMPTY_COMMENT",
        message: "Nội dung bình luận không được trống",
      });
    }

    const members = await this.prisma.organizationMember.findMany({
      where: { organizationId, status: MembershipStatus.ACTIVE },
      include: { user: { select: { id: true, name: true } } },
    });
    const mentionedUserIds = this.parseMentions(body, members.map((m) => m.user));

    const comment = await this.prisma.taskComment.create({
      data: {
        organizationId,
        taskId,
        authorId,
        body,
        mentionedUserIds,
      },
      include: {
        author: {
          select: { id: true, name: true, email: true, avatar: true },
        },
      },
    });

    return {
      id: comment.id,
      body: comment.body,
      mentionedUserIds: comment.mentionedUserIds,
      createdAt: comment.createdAt,
      author: comment.author,
    };
  }

  /** Parse @Name mentions (case-insensitive, longest name first). */
  private parseMentions(
    body: string,
    users: Array<{ id: string; name: string }>,
  ): string[] {
    const sorted = [...users].sort((a, b) => b.name.length - a.name.length);
    const found = new Set<string>();
    const lower = body;
    for (const u of sorted) {
      const re = new RegExp(
        `@${escapeRegExp(u.name)}\\b`,
        "iu",
      );
      if (re.test(lower)) found.add(u.id);
    }
    // also @uuid
    const uuidRe =
      /@([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi;
    let m: RegExpExecArray | null;
    while ((m = uuidRe.exec(body)) !== null) {
      if (users.some((u) => u.id === m![1])) found.add(m[1]);
    }
    return Array.from(found);
  }

  // ─── Attachments ─────────────────────────────────────────

  async listAttachments(organizationId: string, taskId: string) {
    await this.assertTask(organizationId, taskId);
    const rows = await this.prisma.taskAttachment.findMany({
      where: { organizationId, taskId, resultId: null },
      orderBy: { createdAt: "desc" },
      include: {
        uploader: {
          select: { id: true, name: true },
        },
      },
    });
    return rows.map((r) => this.presentAttachment(r));
  }

  async uploadAttachment(
    organizationId: string,
    taskId: string,
    uploaderId: string,
    file: {
      originalname: string;
      mimetype: string;
      size: number;
      buffer?: Buffer;
      stream?: Readable;
    },
  ) {
    await this.assertTask(organizationId, taskId);
    if (!file || file.size <= 0) {
      throw new BadRequestException({
        code: "FILE_REQUIRED",
        message: "Chưa chọn file",
      });
    }
    if (file.size > MAX_FILE_BYTES) {
      throw new BadRequestException({
        code: "FILE_TOO_LARGE",
        message: "File tối đa 8MB",
      });
    }

    const safeName = file.originalname.replace(/[^\w.\- ()à-ỹÀ-Ỹ]+/gi, "_").slice(0, 180);
    const id = randomUUID();
    const dir = join(UPLOAD_ROOT, organizationId, taskId);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    const storagePath = join(dir, `${id}-${safeName}`);

    if (file.buffer) {
      const { writeFileSync } = await import("node:fs");
      writeFileSync(storagePath, file.buffer);
    } else if (file.stream) {
      await pipeline(file.stream, createWriteStream(storagePath));
    } else {
      throw new BadRequestException({
        code: "FILE_REQUIRED",
        message: "Không đọc được nội dung file",
      });
    }

    const row = await this.prisma.taskAttachment.create({
      data: {
        id,
        organizationId,
        taskId,
        uploaderId,
        fileName: safeName || "file",
        mimeType: file.mimetype || "application/octet-stream",
        sizeBytes: file.size,
        storagePath,
      },
      include: {
        uploader: { select: { id: true, name: true } },
      },
    });
    return this.presentAttachment(row);
  }

  /** A link "attachment": stored as a row with a URL and no file bytes. */
  async addLinkAttachment(
    organizationId: string,
    taskId: string,
    uploaderId: string,
    dto: AddLinkAttachmentDto,
  ) {
    await this.assertTask(organizationId, taskId);
    const url = dto.url.trim();
    const row = await this.prisma.taskAttachment.create({
      data: {
        organizationId,
        taskId,
        uploaderId,
        fileName: dto.label?.trim() || linkTitle(url),
        mimeType: "text/uri-list",
        sizeBytes: 0,
        storagePath: "",
        url,
      },
      include: { uploader: { select: { id: true, name: true } } },
    });
    return this.presentAttachment(row);
  }

  async getAttachmentFile(organizationId: string, attachmentId: string) {
    const row = await this.prisma.taskAttachment.findFirst({
      where: { id: attachmentId, organizationId },
    });
    if (!row || !row.storagePath || !existsSync(row.storagePath)) {
      throw new NotFoundException({
        code: "ATTACHMENT_NOT_FOUND",
        message: "File không tồn tại",
      });
    }
    return row;
  }

  async deleteAttachment(
    organizationId: string,
    taskId: string,
    attachmentId: string,
  ) {
    const row = await this.prisma.taskAttachment.findFirst({
      where: { id: attachmentId, organizationId, taskId },
    });
    if (!row) {
      throw new NotFoundException({
        code: "ATTACHMENT_NOT_FOUND",
        message: "File không tồn tại",
      });
    }
    await this.prisma.taskAttachment.delete({ where: { id: attachmentId } });
    try {
      if (row.storagePath && existsSync(row.storagePath)) unlinkSync(row.storagePath);
    } catch {
      /* ignore fs */
    }
    return { id: attachmentId, deleted: true };
  }

  private presentAttachment(row: {
    id: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    createdAt: Date;
    url?: string | null;
    uploader?: { id: string; name: string };
  }) {
    return {
      id: row.id,
      url: row.url ?? null,
      fileName: row.fileName,
      mimeType: row.mimeType,
      sizeBytes: row.sizeBytes,
      createdAt: row.createdAt,
      uploader: row.uploader ?? null,
      downloadUrl: `/api/v1/tasks/attachments/${row.id}/download`,
    };
  }

  /** Seed default labels for org if empty */
  async ensureDefaultLabels(organizationId: string) {
    const count = await this.prisma.label.count({ where: { organizationId } });
    if (count > 0) return;
    const defaults = [
      { name: "Bug", color: "#ef4444" },
      { name: "Feature", color: "#4f46e5" },
      { name: "Urgent", color: "#f59e0b" },
      { name: "Design", color: "#ec4899" },
    ];
    await this.prisma.label.createMany({
      data: defaults.map((d) => ({ organizationId, ...d })),
      skipDuplicates: true,
    });
  }
}

function linkTitle(url: string) {
  try {
    const u = new URL(url);
    const path = u.pathname.length > 40 ? `${u.pathname.slice(0, 40)}…` : u.pathname;
    return `${u.hostname}${path === "/" ? "" : path}`;
  } catch {
    return url.slice(0, 180);
  }
}

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
