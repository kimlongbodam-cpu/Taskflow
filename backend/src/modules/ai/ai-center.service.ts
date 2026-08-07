import { Injectable } from "@nestjs/common";
import {
  ReminderStatus,
  TaskStatus,
} from "@prisma/client";
import { PrismaService } from "@/platform/database/prisma.service";

@Injectable()
export class AiCenterService {
  constructor(private readonly prisma: PrismaService) {}

  async getOverview(organizationId: string) {
    const now = new Date();
    const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const in48h = new Date(now.getTime() + 48 * 60 * 60 * 1000);

    const [
      openWithDue,
      overdue,
      dueSoon,
      scheduledReminders,
      sentThisWeek,
      failedReminders,
      reminderLogs,
      aiAudits,
      aiChatDraftsWeek,
      reportDraftsWeek,
    ] = await Promise.all([
      this.prisma.task.count({
        where: {
          organizationId,
          deletedAt: null,
          status: { not: TaskStatus.DONE },
          dueAt: { not: null },
        },
      }),
      this.prisma.task.count({
        where: {
          organizationId,
          deletedAt: null,
          status: { not: TaskStatus.DONE },
          dueAt: { lt: now },
        },
      }),
      this.prisma.task.count({
        where: {
          organizationId,
          deletedAt: null,
          status: { not: TaskStatus.DONE },
          dueAt: { gte: now, lte: in48h },
        },
      }),
      this.prisma.reminder.count({
        where: {
          organizationId,
          status: ReminderStatus.SCHEDULED,
        },
      }),
      this.prisma.reminder.count({
        where: {
          organizationId,
          status: ReminderStatus.SENT,
          sentAt: { gte: weekAgo },
        },
      }),
      this.prisma.reminder.count({
        where: {
          organizationId,
          status: ReminderStatus.FAILED,
        },
      }),
      this.prisma.reminder.findMany({
        where: { organizationId },
        orderBy: { remindAt: "desc" },
        take: 40,
        include: {
          task: { select: { id: true, title: true } },
          user: { select: { id: true, name: true } },
        },
      }),
      this.prisma.auditLog.findMany({
        where: {
          organizationId,
          OR: [
            { actorType: "AI" },
            {
              actionType: {
                in: [
                  "report.draft.created",
                  "report.draft.approved",
                  "report.draft.rejected",
                  "channel.created",
                ],
              },
            },
          ],
        },
        orderBy: { createdAt: "desc" },
        take: 30,
      }),
      this.prisma.task.count({
        where: {
          organizationId,
          deletedAt: null,
          source: "AI_CHAT",
          createdAt: { gte: weekAgo },
        },
      }),
      this.prisma.auditLog.count({
        where: {
          organizationId,
          actionType: "report.draft.created",
          createdAt: { gte: weekAgo },
        },
      }),
    ]);

    const logs = [
      ...reminderLogs.map((r) => ({
        id: r.id,
        kind: "reminder" as const,
        action:
          r.content ??
          `${r.ruleKey} · ${r.task?.title ?? "task"} → ${r.user?.name ?? "?"}`,
        channel: r.channel === "EMAIL" ? "Email" : "In-app",
        time: (r.sentAt ?? r.remindAt).toISOString(),
        status: mapReminderStatus(r.status),
        meta: {
          ruleKey: r.ruleKey,
          taskId: r.taskId,
          userId: r.userId,
        },
      })),
      ...aiAudits.map((a) => ({
        id: a.id,
        kind: "audit" as const,
        action: humanizeAudit(a.actionType),
        channel: a.actorType === "AI" ? "AI" : "Hệ thống",
        time: a.createdAt.toISOString(),
        status: auditStatus(a.actionType),
        meta: {
          entityType: a.entityType,
          entityId: a.entityId,
        },
      })),
    ]
      .sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime())
      .slice(0, 50);

    return {
      capabilities: {
        deadlineWatch: {
          enabled: true,
          watching: openWithDue,
          overdue,
          dueSoon,
        },
        reminders: {
          enabled: true,
          scheduled: scheduledReminders,
          sentThisWeek,
          failed: failedReminders,
        },
        chatTaskDraft: {
          enabled: true,
          createdThisWeek: aiChatDraftsWeek,
        },
        reportDraft: {
          enabled: true,
          createdThisWeek: reportDraftsWeek,
        },
      },
      policy: {
        personalizeReminder: true,
        ruleFallback: true,
        readAiCommands: true,
        requireDraftApproval: true,
      },
      logs,
      generatedAt: now.toISOString(),
    };
  }
}

function mapReminderStatus(
  status: ReminderStatus,
): "sent" | "scheduled" | "failed" | "pending" {
  switch (status) {
    case ReminderStatus.SENT:
      return "sent";
    case ReminderStatus.FAILED:
      return "failed";
    case ReminderStatus.PROCESSING:
      return "pending";
    case ReminderStatus.CANCELLED:
      return "failed";
    default:
      return "scheduled";
  }
}

function humanizeAudit(action: string) {
  const map: Record<string, string> = {
    "report.draft.created": "AI tạo báo cáo nháp",
    "report.draft.approved": "Duyệt báo cáo nháp",
    "report.draft.rejected": "Từ chối báo cáo nháp",
    "channel.created": "Tạo kênh chat",
    "task.created": "Tạo task",
  };
  return map[action] ?? action;
}

function auditStatus(
  action: string,
): "sent" | "scheduled" | "failed" | "pending" {
  if (action.endsWith(".approved") || action.endsWith(".created")) {
    return action.includes("draft.created") ? "pending" : "sent";
  }
  if (action.endsWith(".rejected")) return "failed";
  return "scheduled";
}
