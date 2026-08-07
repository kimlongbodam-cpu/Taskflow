import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import {
  ReminderChannel,
  ReminderStatus,
  TaskStatus,
} from "@prisma/client";
import { PrismaService } from "@/platform/database/prisma.service";
import { RealtimeService } from "@/platform/realtime/realtime.service";

const RULES = [
  { key: "before_24h", offsetMs: -24 * 60 * 60 * 1000 },
  { key: "before_1h", offsetMs: -60 * 60 * 1000 },
  { key: "overdue", offsetMs: 0 },
] as const;

@Injectable()
export class RemindersService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RemindersService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  onModuleInit() {
    // Poll every 20s for due reminders (no Redis/BullMQ in local MVP).
    this.timer = setInterval(() => {
      void this.processDueReminders().catch((error) => {
        this.logger.error(
          `processDueReminders failed: ${error instanceof Error ? error.message : error}`,
        );
      });
    }, 20_000);
    // run once shortly after boot
    setTimeout(() => {
      void this.processDueReminders();
    }, 3_000);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /**
   * Cancel pending reminders and recreate schedule for current assignees + dueAt.
   */
  async rescheduleForTask(organizationId: string, taskId: string) {
    const task = await this.prisma.task.findFirst({
      where: { id: taskId, organizationId, deletedAt: null },
      include: {
        assignees: { select: { userId: true } },
      },
    });
    if (!task) return { scheduled: 0 };

    await this.prisma.reminder.updateMany({
      where: {
        organizationId,
        taskId,
        status: ReminderStatus.SCHEDULED,
      },
      data: { status: ReminderStatus.CANCELLED },
    });

    if (
      !task.dueAt ||
      task.status === TaskStatus.DONE ||
      task.assignees.length === 0
    ) {
      return { scheduled: 0 };
    }

    const now = Date.now();
    const dueMs = task.dueAt.getTime();
    const rows: Array<{
      organizationId: string;
      taskId: string;
      userId: string;
      ruleKey: string;
      remindAt: Date;
      channel: ReminderChannel;
      status: ReminderStatus;
      content: string;
      dedupeKey: string;
    }> = [];

    for (const assignee of task.assignees) {
      for (const rule of RULES) {
        const remindAt = new Date(dueMs + rule.offsetMs);
        // Skip past slots except allow overdue if already past due by < 7 days
        if (remindAt.getTime() < now - 60_000) {
          if (rule.key !== "overdue") continue;
          if (dueMs < now - 7 * 24 * 60 * 60 * 1000) continue;
          // schedule overdue immediately if task already past due
          if (dueMs <= now) {
            // will be picked up on next process cycle
          } else {
            continue;
          }
        }

        const remindAtIso = remindAt.toISOString();
        const content =
          rule.key === "overdue"
            ? `Task “${task.title}” đã quá hạn`
            : rule.key === "before_1h"
              ? `Còn 1 giờ tới deadline “${task.title}”`
              : `Còn 24 giờ tới deadline “${task.title}”`;

        rows.push({
          organizationId,
          taskId,
          userId: assignee.userId,
          ruleKey: rule.key,
          remindAt: dueMs <= now && rule.key === "overdue" ? new Date() : remindAt,
          channel: ReminderChannel.INAPP,
          status: ReminderStatus.SCHEDULED,
          content,
          dedupeKey: `${organizationId}:${taskId}:${assignee.userId}:${rule.key}:${remindAtIso}:INAPP`,
        });
      }
    }

    if (rows.length === 0) return { scheduled: 0 };

    // createMany skipDuplicates via unique dedupeKey
    const result = await this.prisma.reminder.createMany({
      data: rows,
      skipDuplicates: true,
    });
    return { scheduled: result.count };
  }

  async processDueReminders() {
    const due = await this.prisma.reminder.findMany({
      where: {
        status: ReminderStatus.SCHEDULED,
        remindAt: { lte: new Date() },
      },
      include: {
        task: {
          select: {
            id: true,
            title: true,
            dueAt: true,
            status: true,
            deletedAt: true,
          },
        },
      },
      take: 50,
      orderBy: { remindAt: "asc" },
    });

    for (const reminder of due) {
      // claim
      const claimed = await this.prisma.reminder.updateMany({
        where: {
          id: reminder.id,
          status: ReminderStatus.SCHEDULED,
        },
        data: {
          status: ReminderStatus.PROCESSING,
          attemptCount: { increment: 1 },
        },
      });
      if (claimed.count !== 1) continue;

      try {
        if (
          !reminder.task ||
          reminder.task.deletedAt ||
          reminder.task.status === TaskStatus.DONE
        ) {
          await this.prisma.reminder.update({
            where: { id: reminder.id },
            data: { status: ReminderStatus.CANCELLED },
          });
          continue;
        }

        const notif = await this.prisma.notification.upsert({
          where: {
            organizationId_dedupeKey: {
              organizationId: reminder.organizationId,
              dedupeKey: `reminder:${reminder.id}`,
            },
          },
          update: {},
          create: {
            organizationId: reminder.organizationId,
            userId: reminder.userId,
            type: "task.reminder",
            title: "Nhắc việc",
            body: reminder.content ?? `Nhắc task “${reminder.task.title}”`,
            dedupeKey: `reminder:${reminder.id}`,
            payload: {
              reminderId: reminder.id,
              taskId: reminder.taskId,
              ruleKey: reminder.ruleKey,
            },
          },
        });

        await this.prisma.reminder.update({
          where: { id: reminder.id },
          data: {
            status: ReminderStatus.SENT,
            sentAt: new Date(),
            lastError: null,
          },
        });

        this.realtime.emitToUser(
          reminder.organizationId,
          reminder.userId,
          "notification.created",
          {
            id: notif.id,
            type: notif.type,
            title: notif.title,
            body: notif.body,
            payload: notif.payload,
            createdAt: notif.createdAt,
            readAt: notif.readAt,
          },
        );
        this.realtime.emitToUser(
          reminder.organizationId,
          reminder.userId,
          "reminder.sent",
          {
            reminderId: reminder.id,
            taskId: reminder.taskId,
            ruleKey: reminder.ruleKey,
            content: reminder.content,
          },
        );
      } catch (error) {
        await this.prisma.reminder.update({
          where: { id: reminder.id },
          data: {
            status: ReminderStatus.FAILED,
            lastError:
              error instanceof Error ? error.message.slice(0, 500) : "unknown",
          },
        });
      }
    }

    return { processed: due.length };
  }

  async listForUser(organizationId: string, userId: string, limit = 30) {
    return this.prisma.reminder.findMany({
      where: { organizationId, userId },
      orderBy: { remindAt: "desc" },
      take: limit,
      include: {
        task: { select: { id: true, title: true, dueAt: true, status: true } },
      },
    });
  }
}
