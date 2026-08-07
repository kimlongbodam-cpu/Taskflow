import { Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "@/platform/database/prisma.service";
import { RealtimeService } from "@/platform/realtime/realtime.service";

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  async list(organizationId: string, userId: string, limit = 30) {
    const items = await this.prisma.notification.findMany({
      where: { organizationId, userId },
      orderBy: { createdAt: "desc" },
      take: limit,
    });
    const unreadCount = await this.prisma.notification.count({
      where: { organizationId, userId, readAt: null },
    });
    return { items, unreadCount };
  }

  async markRead(
    organizationId: string,
    userId: string,
    notificationId: string,
  ) {
    const existing = await this.prisma.notification.findFirst({
      where: { id: notificationId, organizationId, userId },
    });
    if (!existing) {
      throw new NotFoundException({
        code: "NOTIFICATION_NOT_FOUND",
        message: "Thông báo không tồn tại",
      });
    }
    if (existing.readAt) return existing;
    return this.prisma.notification.update({
      where: { id: notificationId },
      data: { readAt: new Date() },
    });
  }

  async markAllRead(organizationId: string, userId: string) {
    const result = await this.prisma.notification.updateMany({
      where: { organizationId, userId, readAt: null },
      data: { readAt: new Date() },
    });
    return { updated: result.count };
  }

  async createAndPush(input: {
    organizationId: string;
    userId: string;
    type: string;
    title: string;
    body: string;
    dedupeKey: string;
    payload?: Prisma.InputJsonValue;
  }) {
    const notif = await this.prisma.notification.upsert({
      where: {
        organizationId_dedupeKey: {
          organizationId: input.organizationId,
          dedupeKey: input.dedupeKey,
        },
      },
      update: {},
      create: {
        organizationId: input.organizationId,
        userId: input.userId,
        type: input.type,
        title: input.title,
        body: input.body,
        dedupeKey: input.dedupeKey,
        payload: input.payload ?? {},
      },
    });

    this.realtime.emitToUser(
      input.organizationId,
      input.userId,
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
    return notif;
  }
}
