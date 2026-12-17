import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { OrganizationRole, Prisma } from "@prisma/client";
import { PrismaService } from "@/platform/database/prisma.service";
import { TaskResultDto } from "./dto/task-result.dto";
import { TaskExtrasService } from "./task-extras.service";

type ResultLink = { label: string; url: string };
type ResultMetric = { name: string; value: number; unit: string };

const resultInclude = {
  author: { select: { id: true, name: true, email: true, avatar: true } },
  attachments: {
    orderBy: { createdAt: "asc" as const },
    include: { uploader: { select: { id: true, name: true } } },
  },
  task: { select: { id: true, title: true, status: true } },
} satisfies Prisma.TaskResultInclude;

type ResultRow = Prisma.TaskResultGetPayload<{ include: typeof resultInclude }>;

/** Result updates on tasks (note, links, KPI numbers, files) and their roll-up per project. */
@Injectable()
export class TaskResultsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly extras: TaskExtrasService,
  ) {}

  async listForTask(organizationId: string, taskId: string, viewer: Viewer) {
    await this.assertTask(organizationId, taskId);
    const rows = await this.prisma.taskResult.findMany({
      where: { organizationId, taskId },
      orderBy: { createdAt: "desc" },
      include: resultInclude,
    });
    return rows.map((r) => this.present(r, viewer));
  }

  async create(organizationId: string, taskId: string, viewer: Viewer, dto: TaskResultDto) {
    await this.assertTask(organizationId, taskId);
    const row = await this.prisma.taskResult.create({
      data: {
        organizationId,
        taskId,
        authorId: viewer.userId,
        note: cleanNote(dto.note),
        links: cleanLinks(dto.links),
        metrics: cleanMetrics(dto.metrics),
      },
      include: resultInclude,
    });
    return this.present(row, viewer);
  }

  async update(
    organizationId: string,
    taskId: string,
    resultId: string,
    viewer: Viewer,
    dto: TaskResultDto,
  ) {
    await this.findEditable(organizationId, taskId, resultId, viewer);
    const row = await this.prisma.taskResult.update({
      where: { id: resultId },
      data: {
        ...(dto.note !== undefined ? { note: cleanNote(dto.note) } : {}),
        ...(dto.links !== undefined ? { links: cleanLinks(dto.links) } : {}),
        ...(dto.metrics !== undefined ? { metrics: cleanMetrics(dto.metrics) } : {}),
      },
      include: resultInclude,
    });
    return this.present(row, viewer);
  }

  async remove(organizationId: string, taskId: string, resultId: string, viewer: Viewer) {
    const row = await this.findEditable(organizationId, taskId, resultId, viewer);
    // Delete files through TaskExtrasService so the stored bytes go too (disk or KV).
    for (const att of row.attachments) {
      await this.extras.deleteAttachment(organizationId, taskId, att.id);
    }
    await this.prisma.taskResult.delete({ where: { id: resultId } });
    return { id: resultId, deleted: true };
  }

  async addFile(
    organizationId: string,
    taskId: string,
    resultId: string,
    viewer: Viewer,
    file: Parameters<TaskExtrasService["uploadAttachment"]>[3],
  ) {
    await this.findEditable(organizationId, taskId, resultId, viewer);
    const att = await this.extras.uploadAttachment(organizationId, taskId, viewer.userId, file);
    await this.prisma.taskAttachment.update({
      where: { id: att.id },
      data: { resultId },
    });
    return att;
  }

  /** All results of a project's tasks, plus KPI totals summed per metric name + unit. */
  async listForProject(organizationId: string, projectId: string, viewer: Viewer) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, organizationId, deletedAt: null },
      select: { id: true },
    });
    if (!project) {
      throw new NotFoundException({
        code: "PROJECT_NOT_FOUND",
        message: "Dự án không tồn tại",
      });
    }
    const rows = await this.prisma.taskResult.findMany({
      where: { organizationId, task: { projectId, deletedAt: null } },
      orderBy: { createdAt: "desc" },
      include: resultInclude,
    });
    const results = rows.map((r) => this.present(r, viewer));

    const totals = new Map<string, { name: string; unit: string; value: number; count: number }>();
    for (const r of results) {
      for (const m of r.metrics) {
        const key = `${m.name.toLocaleLowerCase("vi")}|${m.unit.toLocaleLowerCase("vi")}`;
        const t = totals.get(key) ?? { name: m.name, unit: m.unit, value: 0, count: 0 };
        t.value += m.value;
        t.count += 1;
        totals.set(key, t);
      }
    }
    return {
      results,
      totals: [...totals.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "vi")),
      summary: {
        results: results.length,
        tasks: new Set(results.map((r) => r.task.id)).size,
        links: results.reduce((n, r) => n + r.links.length, 0),
        files: results.reduce((n, r) => n + r.attachments.length, 0),
      },
    };
  }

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

  private async findEditable(organizationId: string, taskId: string, resultId: string, viewer: Viewer) {
    const row = await this.prisma.taskResult.findFirst({
      where: { id: resultId, organizationId, taskId },
      include: { attachments: { select: { id: true } } },
    });
    if (!row) {
      throw new NotFoundException({
        code: "RESULT_NOT_FOUND",
        message: "Kết quả không tồn tại",
      });
    }
    if (!canEdit(row.authorId, viewer)) {
      throw new ForbiddenException({
        code: "RESULT_FORBIDDEN",
        message: "Chỉ người đăng hoặc quản lý mới sửa/xóa được kết quả này",
      });
    }
    return row;
  }

  private present(row: ResultRow, viewer: Viewer) {
    return {
      id: row.id,
      taskId: row.taskId,
      task: row.task,
      note: row.note,
      links: asArray<ResultLink>(row.links),
      metrics: asArray<ResultMetric>(row.metrics),
      author: row.author,
      attachments: row.attachments.map((a) => ({
        id: a.id,
        url: a.url ?? null,
        fileName: a.fileName,
        mimeType: a.mimeType,
        sizeBytes: a.sizeBytes,
        createdAt: a.createdAt,
        uploader: a.uploader,
        downloadUrl: `/api/v1/tasks/attachments/${a.id}/download`,
      })),
      canEdit: canEdit(row.authorId, viewer),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}

export interface Viewer {
  userId: string;
  role: OrganizationRole;
}

function canEdit(authorId: string, viewer: Viewer) {
  return (
    authorId === viewer.userId ||
    viewer.role === OrganizationRole.ADMIN ||
    viewer.role === OrganizationRole.MANAGER
  );
}

function cleanNote(note: string | undefined) {
  const v = note?.trim();
  return v ? v : null;
}

function cleanLinks(links: TaskResultDto["links"]): ResultLink[] {
  return (links ?? []).map((l) => ({ label: l.label?.trim() ?? "", url: l.url.trim() }));
}

function cleanMetrics(metrics: TaskResultDto["metrics"]): ResultMetric[] {
  return (metrics ?? [])
    .filter((m) => m.name.trim())
    .map((m) => ({ name: m.name.trim(), value: m.value, unit: m.unit?.trim() ?? "" }));
}

function asArray<T>(value: Prisma.JsonValue): T[] {
  // D1 stores JSON as text; Postgres returns parsed JSON.
  const v = typeof value === "string" ? JSON.parse(value) : value;
  return Array.isArray(v) ? (v as T[]) : [];
}
