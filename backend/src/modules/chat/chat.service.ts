import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  ActorType,
  ChannelType,
  MembershipStatus,
  MessageAuthorType,
  Prisma,
  TaskPriority,
} from "@prisma/client";
import { PrismaService } from "@/platform/database/prisma.service";
import { RealtimeService } from "@/platform/realtime/realtime.service";
import { CreateChannelDto } from "./dto/create-channel.dto";
import { CreateDirectDto } from "./dto/create-direct.dto";
import { CreateMessageDto } from "./dto/create-message.dto";
import { ListMessagesQuery } from "./dto/list-messages.query";

const messageInclude = {
  author: {
    select: {
      id: true,
      name: true,
      email: true,
      avatar: true,
    },
  },
} satisfies Prisma.MessageInclude;

@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  async createChannel(
    organizationId: string,
    actorId: string,
    dto: CreateChannelDto,
  ) {
    const name = this.normalizeChannelName(dto.name);
    if (name.length < 2) {
      throw new BadRequestException({
        code: "INVALID_CHANNEL_NAME",
        message: "Tên nhóm phải có ít nhất 2 ký tự",
      });
    }

    const requestedIds = Array.from(
      new Set([...(dto.memberIds ?? []), actorId]),
    );

    const activeMembers = await this.prisma.organizationMember.findMany({
      where: {
        organizationId,
        status: MembershipStatus.ACTIVE,
        userId: { in: requestedIds },
      },
      select: { userId: true },
    });
    if (activeMembers.length !== requestedIds.length) {
      throw new BadRequestException({
        code: "INVALID_MEMBER",
        message: "Chỉ được thêm thành viên đang hoạt động trong tổ chức",
      });
    }

    const existing = await this.prisma.channel.findFirst({
      where: {
        organizationId,
        name,
        type: ChannelType.CUSTOM,
      },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException({
        code: "CHANNEL_NAME_EXISTS",
        message: "Tên nhóm đã tồn tại — hãy chọn tên khác",
      });
    }

    const actor = await this.prisma.user.findUnique({
      where: { id: actorId },
      select: { name: true },
    });

    const channel = await this.prisma.$transaction(async (tx) => {
      // Nested member create is awkward with composite (orgId, channelId) FK —
      // create channel then members explicitly (same pattern as seed).
      const created = await tx.channel.create({
        data: {
          organizationId,
          name,
          type: ChannelType.CUSTOM,
        },
      });

      await tx.channelMember.createMany({
        data: requestedIds.map((userId) => ({
          organizationId,
          channelId: created.id,
          userId,
        })),
      });

      await tx.message.create({
        data: {
          organizationId,
          channelId: created.id,
          authorType: MessageAuthorType.SYSTEM,
          authorId: null,
          body: `${actor?.name ?? "Ai đó"} đã tạo nhóm “${name}”`,
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorType: ActorType.USER,
          actorId,
          actionType: "channel.created",
          entityType: "channel",
          entityId: created.id,
          payload: {
            name,
            type: ChannelType.CUSTOM,
            memberIds: requestedIds,
          },
        },
      });

      return {
        ...created,
        _count: { members: requestedIds.length },
      };
    });

    const presented = {
      id: channel.id,
      name: channel.name,
      type: channel.type,
      memberCount: channel._count.members,
      lastMessage: null as null,
      lastReadMessageId: null as null,
      peer: null as null,
      displayName: channel.name,
    };

    // Notify all members so their channel list can refresh.
    for (const userId of requestedIds) {
      this.realtime.emitToUser(
        organizationId,
        userId,
        "channel.created",
        presented,
      );
    }

    return presented;
  }

  /**
   * Open or reuse a 1-1 (DIRECT) channel with another org member.
   * Idempotent: same pair always returns the same channel.
   */
  async createDirect(
    organizationId: string,
    actorId: string,
    dto: CreateDirectDto,
  ) {
    const peerId = dto.userId;
    if (peerId === actorId) {
      throw new BadRequestException({
        code: "DIRECT_SELF",
        message: "Không thể chat 1-1 với chính mình",
      });
    }

    const active = await this.prisma.organizationMember.findMany({
      where: {
        organizationId,
        status: MembershipStatus.ACTIVE,
        userId: { in: [actorId, peerId] },
      },
      select: { userId: true },
    });
    if (active.length !== 2) {
      throw new BadRequestException({
        code: "INVALID_MEMBER",
        message: "Chỉ chat 1-1 với thành viên đang hoạt động trong tổ chức",
      });
    }

    const pairKey = [actorId, peerId].sort().join(":");
    const name = `dm:${pairKey}`;

    const peer = await this.prisma.user.findUnique({
      where: { id: peerId },
      select: { id: true, name: true, email: true, avatar: true },
    });
    const actor = await this.prisma.user.findUnique({
      where: { id: actorId },
      select: { id: true, name: true },
    });

    const existing = await this.prisma.channel.findFirst({
      where: {
        organizationId,
        name,
        type: ChannelType.DIRECT,
      },
      include: {
        _count: { select: { members: true } },
        messages: {
          orderBy: { createdAt: "desc" },
          take: 1,
          include: messageInclude,
        },
        members: {
          where: { userId: actorId },
          select: { lastReadMessageId: true },
        },
      },
    });

    if (existing) {
      // Ensure both members still present (repair if needed)
      await this.prisma.channelMember.createMany({
        data: [
          { organizationId, channelId: existing.id, userId: actorId },
          { organizationId, channelId: existing.id, userId: peerId },
        ],
        skipDuplicates: true,
      });
      const last = existing.messages[0] ?? null;
      return {
        id: existing.id,
        name: existing.name,
        type: existing.type,
        memberCount: 2,
        lastMessage: last ? this.presentMessage(last) : null,
        lastReadMessageId: existing.members[0]?.lastReadMessageId ?? null,
        peer,
        displayName: peer?.name ?? "Tin nhắn 1-1",
      };
    }

    const channel = await this.prisma.$transaction(async (tx) => {
      const created = await tx.channel.create({
        data: {
          organizationId,
          name,
          type: ChannelType.DIRECT,
        },
      });

      await tx.channelMember.createMany({
        data: [
          { organizationId, channelId: created.id, userId: actorId },
          { organizationId, channelId: created.id, userId: peerId },
        ],
      });

      await tx.message.create({
        data: {
          organizationId,
          channelId: created.id,
          authorType: MessageAuthorType.SYSTEM,
          authorId: null,
          body: `${actor?.name ?? "Ai đó"} đã bắt đầu chat với ${peer?.name ?? "thành viên"}`,
        },
      });

      await tx.auditLog.create({
        data: {
          organizationId,
          actorType: ActorType.USER,
          actorId,
          actionType: "channel.direct.created",
          entityType: "channel",
          entityId: created.id,
          payload: {
            type: ChannelType.DIRECT,
            memberIds: [actorId, peerId],
          },
        },
      });

      return created;
    });

    const presented = {
      id: channel.id,
      name: channel.name,
      type: ChannelType.DIRECT,
      memberCount: 2,
      lastMessage: null as null,
      lastReadMessageId: null as null,
      peer,
      displayName: peer?.name ?? "Tin nhắn 1-1",
    };

    for (const uid of [actorId, peerId]) {
      // Each side sees the other as peer in their own client
      const forUser = {
        ...presented,
        peer:
          uid === actorId
            ? peer
            : {
                id: actorId,
                name: actor?.name ?? "Người dùng",
                email: "",
                avatar: null as string | null,
              },
        displayName:
          uid === actorId
            ? (peer?.name ?? "Tin nhắn 1-1")
            : (actor?.name ?? "Tin nhắn 1-1"),
      };
      this.realtime.emitToUser(
        organizationId,
        uid,
        "channel.created",
        forUser,
      );
    }

    return presented;
  }

  async listChannels(organizationId: string, userId: string) {
    const memberships = await this.prisma.channelMember.findMany({
      where: { organizationId, userId },
      include: {
        channel: {
          include: {
            messages: {
              orderBy: { createdAt: "desc" },
              take: 1,
              include: messageInclude,
            },
            members: {
              include: {
                user: {
                  select: {
                    id: true,
                    name: true,
                    email: true,
                    avatar: true,
                  },
                },
              },
            },
            _count: { select: { members: true } },
          },
        },
      },
      orderBy: { joinedAt: "asc" },
    });

    return memberships.map((row) => {
      const last = row.channel.messages[0] ?? null;
      const isDirect = row.channel.type === ChannelType.DIRECT;
      const peer = isDirect
        ? (row.channel.members.find((m) => m.userId !== userId)?.user ?? null)
        : null;
      return {
        id: row.channel.id,
        name: row.channel.name,
        type: row.channel.type,
        memberCount: row.channel._count.members,
        lastMessage: last ? this.presentMessage(last) : null,
        lastReadMessageId: row.lastReadMessageId,
        peer,
        displayName: isDirect
          ? (peer?.name ?? "Tin nhắn 1-1")
          : row.channel.name,
      };
    });
  }

  async getChannel(organizationId: string, userId: string, channelId: string) {
    await this.assertMember(organizationId, userId, channelId);
    const channel = await this.prisma.channel.findFirst({
      where: { id: channelId, organizationId },
      include: {
        members: {
          include: {
            user: {
              select: { id: true, name: true, email: true, avatar: true },
            },
          },
        },
        _count: { select: { members: true } },
      },
    });
    if (!channel) this.throwChannelNotFound();
    const isDirect = channel.type === ChannelType.DIRECT;
    const peer = isDirect
      ? (channel.members.find((m) => m.user.id !== userId)?.user ?? null)
      : null;
    return {
      id: channel.id,
      name: channel.name,
      type: channel.type,
      memberCount: channel._count.members,
      members: channel.members.map((m) => m.user),
      peer,
      displayName: isDirect
        ? (peer?.name ?? "Tin nhắn 1-1")
        : channel.name,
    };
  }

  async listMessages(
    organizationId: string,
    userId: string,
    channelId: string,
    query: ListMessagesQuery,
  ) {
    await this.assertMember(organizationId, userId, channelId);

    const rows = await this.prisma.message.findMany({
      where: { organizationId, channelId },
      include: messageInclude,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: query.limit + 1,
      ...(query.cursor
        ? { cursor: { id: query.cursor }, skip: 1 }
        : {}),
    });

    const hasMore = rows.length > query.limit;
    const page = hasMore ? rows.slice(0, query.limit) : rows;
    // return chronological for UI
    const items = page.reverse().map((row) => this.presentMessage(row));

    return {
      items,
      nextCursor: hasMore ? page[0]?.id : undefined,
    };
  }

  async sendMessage(
    organizationId: string,
    userId: string,
    channelId: string,
    dto: CreateMessageDto,
  ) {
    await this.assertMember(organizationId, userId, channelId);

    const body = dto.body.trim();
    if (!body) {
      throw new BadRequestException({
        code: "EMPTY_MESSAGE",
        message: "Nội dung tin nhắn không được để trống",
      });
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const userMessage = await tx.message.create({
        data: {
          organizationId,
          channelId,
          authorType: MessageAuthorType.USER,
          authorId: userId,
          body,
          replyToId: dto.replyToId,
        },
        include: messageInclude,
      });

      const created: ReturnType<ChatService["presentMessage"]>[] = [
        this.presentMessage(userMessage),
      ];

      const aiDraft = this.parseAiTaskCommand(body);
      if (aiDraft) {
        // pick first active member other than sender as suggested assignee
        const members = await tx.organizationMember.findMany({
          where: {
            organizationId,
            status: "ACTIVE",
          },
          include: {
            user: {
              select: { id: true, name: true, email: true, avatar: true },
            },
          },
          take: 10,
        });
        const assignee =
          members.find((m) => m.userId !== userId)?.user ??
          members[0]?.user ??
          null;

        const due = new Date();
        due.setDate(due.getDate() + 3);
        due.setHours(17, 0, 0, 0);

        const metadata = {
          draft: {
            id: `draft-${userMessage.id}`,
            title: aiDraft.title,
            priority: aiDraft.priority,
            assigneeId: assignee?.id ?? null,
            assignee: assignee,
            deadline: due.toISOString(),
            reminder: "Trước 1 ngày + trước 2 giờ",
            status: "pending",
            sourceMessageId: userMessage.id,
          },
        };

        const aiMessage = await tx.message.create({
          data: {
            organizationId,
            channelId,
            authorType: MessageAuthorType.AI,
            authorId: null,
            body: "Đã tạo task nháp từ lệnh của bạn. Task chưa có hiệu lực cho đến khi được duyệt.",
            metadata,
          },
          include: messageInclude,
        });
        created.push(this.presentMessage(aiMessage));
      }

      await Promise.all([
        tx.auditLog.create({
          data: {
            organizationId,
            actorType: ActorType.USER,
            actorId: userId,
            actionType: "message.created",
            entityType: "message",
            entityId: userMessage.id,
            payload: {
              channelId,
              bodyPreview: body.slice(0, 200),
              aiDraft: Boolean(aiDraft),
            },
          },
        }),
        tx.outboxEvent.create({
          data: {
            organizationId,
            eventType: "message.created",
            aggregateType: "message",
            aggregateId: userMessage.id,
            payload: {
              channelId,
              messageId: userMessage.id,
            },
          },
        }),
      ]);

      return { messages: created };
    });

    // Emit only after DB commit so receivers see consistent data.
    for (const message of result.messages) {
      this.realtime.emitToChannel(
        organizationId,
        channelId,
        "message.created",
        message,
      );
    }

    return result;
  }

  async markRead(
    organizationId: string,
    userId: string,
    channelId: string,
    messageId: string,
  ) {
    await this.assertMember(organizationId, userId, channelId);
    await this.prisma.channelMember.update({
      where: {
        organizationId_channelId_userId: {
          organizationId,
          channelId,
          userId,
        },
      },
      data: { lastReadMessageId: messageId },
    });
    return { channelId, lastReadMessageId: messageId };
  }

  private parseAiTaskCommand(body: string): {
    title: string;
    priority: TaskPriority;
  } | null {
    const text = body.normalize("NFC");
    if (!/@ai\b/i.test(text)) return null;

    // Accept "tạo/tao task", or "@AI task: ..."
    const commandLike =
      /(t[aạàáảãăắằẳẵặâấầẩẫậ]o|tao)\s*task/i.test(text) ||
      /@ai[^\n]*\btask\b/i.test(text);
    if (!commandLike) return null;

    const match =
      text.match(
        /@ai[^\n]*?(?:t[aạàáảãăắằẳẵặâấầẩẫậ]o|tao)?\s*task\s*[:\-]?\s*(.+)$/i,
      ) ?? text.match(/task\s*[:\-]\s*(.+)$/i);

    let title = match?.[1]?.trim() ?? "";
    if (!title) {
      title = text
        .replace(/@ai/gi, "")
        .replace(/(t[aạàáảãăắằẳẵặâấầẩẫậ]o|tao)\s*task/gi, "")
        .replace(/\btask\b/gi, "")
        .replace(/^[\s:\-–—]+/, "")
        .trim();
    }
    // Strip trailing priority tokens from title
    title = title.replace(/\bP[1-4]\b/gi, "").trim();
    if (title.length < 2) {
      title = "Task từ lệnh chat @AI";
    }
    if (title.length > 240) title = title.slice(0, 240);

    let priority: TaskPriority = TaskPriority.P2;
    if (/\bp1\b/i.test(text)) priority = TaskPriority.P1;
    if (/\bp3\b/i.test(text)) priority = TaskPriority.P3;
    if (/\bp4\b/i.test(text)) priority = TaskPriority.P4;

    return { title, priority };
  }

  private presentMessage(
    row: Prisma.MessageGetPayload<{ include: typeof messageInclude }>,
  ) {
    return {
      id: row.id,
      organizationId: row.organizationId,
      channelId: row.channelId,
      authorType: row.authorType,
      author: row.author,
      body: row.body,
      metadata: row.metadata,
      replyToId: row.replyToId,
      createdAt: row.createdAt,
    };
  }

  private async assertMember(
    organizationId: string,
    userId: string,
    channelId: string,
  ) {
    const membership = await this.prisma.channelMember.findUnique({
      where: {
        organizationId_channelId_userId: {
          organizationId,
          channelId,
          userId,
        },
      },
      select: { userId: true },
    });
    if (!membership) {
      throw new ForbiddenException({
        code: "CHANNEL_ACCESS_DENIED",
        message: "Bạn không phải thành viên kênh này",
      });
    }
  }

  private normalizeChannelName(raw: string) {
    return raw
      .trim()
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-")
      .toLocaleLowerCase("vi");
  }

  private throwChannelNotFound(): never {
    throw new NotFoundException({
      code: "CHANNEL_NOT_FOUND",
      message: "Kênh không tồn tại trong tổ chức hiện tại",
    });
  }
}
