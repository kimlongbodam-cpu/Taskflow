import { BadRequestException, NotFoundException } from "@nestjs/common";
import { TaskExtrasService } from "@/modules/tasks/task-extras.service";

const MAX_FILE_BYTES = 8 * 1024 * 1024;

/** TaskExtrasService with attachment bytes stored in Workers KV instead of the local disk. */
export class WorkerTaskExtrasService extends TaskExtrasService {
  constructor(
    private readonly db: ConstructorParameters<typeof TaskExtrasService>[0],
    private readonly kv: KVNamespace,
  ) {
    super(db);
  }

  async uploadAttachment(
    organizationId: string,
    taskId: string,
    uploaderId: string,
    file: { originalname: string; mimetype: string; size: number; buffer?: Uint8Array | ArrayBuffer },
  ) {
    const task = await this.db.task.findFirst({ where: { id: taskId, organizationId, deletedAt: null }, select: { id: true } });
    if (!task) throw new NotFoundException({ code: "TASK_NOT_FOUND", message: "Task không tồn tại" });
    if (!file || file.size <= 0 || !file.buffer) throw new BadRequestException({ code: "FILE_REQUIRED", message: "Chưa chọn file" });
    if (file.size > MAX_FILE_BYTES) throw new BadRequestException({ code: "FILE_TOO_LARGE", message: "File tối đa 8MB" });

    const safeName = file.originalname.replace(/[^\w.\- ()à-ỹÀ-Ỹ]+/gi, "_").slice(0, 180);
    const id = crypto.randomUUID();
    const storagePath = `kv:attachments/${organizationId}/${taskId}/${id}`;
    await this.kv.put(storagePath.slice(3), file.buffer);

    const row = await this.db.taskAttachment.create({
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
      include: { uploader: { select: { id: true, name: true } } },
    });
    return {
      id: row.id,
      url: null,
      fileName: row.fileName,
      mimeType: row.mimeType,
      sizeBytes: row.sizeBytes,
      createdAt: row.createdAt,
      uploader: row.uploader ?? null,
      downloadUrl: `/api/v1/tasks/attachments/${row.id}/download`,
    };
  }

  async readAttachment(organizationId: string, attachmentId: string) {
    const row = await this.db.taskAttachment.findFirst({ where: { id: attachmentId, organizationId } });
    const body = row?.storagePath ? await this.kv.get(row.storagePath.replace(/^kv:/, ""), "arrayBuffer") : null;
    if (!row || !body) throw new NotFoundException({ code: "ATTACHMENT_NOT_FOUND", message: "File không tồn tại" });
    return { row, body };
  }

  async deleteAttachment(organizationId: string, taskId: string, attachmentId: string) {
    const row = await this.db.taskAttachment.findFirst({ where: { id: attachmentId, organizationId, taskId } });
    if (!row) throw new NotFoundException({ code: "ATTACHMENT_NOT_FOUND", message: "File không tồn tại" });
    await this.db.taskAttachment.delete({ where: { id: attachmentId } });
    if (row.storagePath) await this.kv.delete(row.storagePath.replace(/^kv:/, "")).catch(() => undefined);
    return { id: attachmentId, deleted: true };
  }
}
