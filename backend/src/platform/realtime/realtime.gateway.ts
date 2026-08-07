import { Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from "@nestjs/websockets";
import { MembershipStatus } from "@prisma/client";
import type { Namespace, Socket } from "socket.io";
import { PrismaService } from "@/platform/database/prisma.service";
import { RealtimeService } from "./realtime.service";

type SocketAuth = {
  token?: string;
  organizationId?: string;
};

type AccessPayload = {
  sub: string;
  email: string;
  tokenType: string;
};

@WebSocketGateway({
  namespace: "/realtime",
  cors: {
    origin: [
      "http://localhost:3000",
      "http://127.0.0.1:3000",
      process.env.FRONTEND_ORIGIN || "http://localhost:3000",
    ],
    credentials: true,
  },
  transports: ["websocket", "polling"],
})
export class RealtimeGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  private readonly logger = new Logger(RealtimeGateway.name);

  // For namespaced gateways this is a Namespace, not the root Server.
  @WebSocketServer()
  server!: Namespace;

  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  afterInit() {
    // Must attach the namespace instance (this.server), not the root Server.
    this.realtime.attachServer(this.server);
    this.logger.log("Realtime gateway ready at /realtime");
  }

  async handleConnection(client: Socket) {
    try {
      const auth = (client.handshake.auth ?? {}) as SocketAuth;
      const token =
        auth.token?.trim() ||
        (typeof client.handshake.headers.authorization === "string"
          ? client.handshake.headers.authorization.replace(/^Bearer\s+/i, "").trim()
          : "") ||
        (typeof client.handshake.query.token === "string"
          ? client.handshake.query.token
          : "");

      const organizationId =
        auth.organizationId?.trim() ||
        (typeof client.handshake.headers["x-organization-id"] === "string"
          ? client.handshake.headers["x-organization-id"].trim()
          : "") ||
        (typeof client.handshake.query.organizationId === "string"
          ? client.handshake.query.organizationId
          : "");

      if (!token || !organizationId) {
        this.logger.warn(
          `Socket rejected ${client.id}: missing token/org (token=${Boolean(token)} org=${Boolean(organizationId)})`,
        );
        client.emit("error", {
          code: "UNAUTHENTICATED",
          message: "Thiếu token hoặc organizationId",
        });
        client.disconnect(true);
        return;
      }

      const payload = await this.jwt.verifyAsync<AccessPayload>(token, {
        secret: this.config.getOrThrow<string>("JWT_ACCESS_SECRET"),
      });
      if (payload.tokenType !== "access") {
        throw new Error("Invalid token type");
      }

      const membership = await this.prisma.organizationMember.findUnique({
        where: {
          organizationId_userId: {
            organizationId,
            userId: payload.sub,
          },
        },
        select: {
          status: true,
          organization: { select: { status: true } },
        },
      });
      if (
        !membership ||
        membership.status !== MembershipStatus.ACTIVE ||
        membership.organization.status !== "ACTIVE"
      ) {
        throw new Error("Organization access denied");
      }

      client.data.userId = payload.sub;
      client.data.organizationId = organizationId;
      client.data.joinedChannels = new Set<string>();

      await client.join(`org:${organizationId}`);
      await client.join(`org:${organizationId}:user:${payload.sub}`);

      this.logger.log(
        `Socket connected ${client.id} user=${payload.sub} org=${organizationId}`,
      );
      client.emit("realtime.ready", {
        orgId: organizationId,
        userId: payload.sub,
        socketId: client.id,
      });
    } catch (error) {
      this.logger.warn(
        `Socket auth failed ${client.id}: ${error instanceof Error ? error.message : error}`,
      );
      client.emit("error", {
        code: "UNAUTHENTICATED",
        message: "Không xác thực được kết nối realtime",
      });
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket) {
    this.logger.debug(
      `Socket disconnected ${client.id} user=${client.data?.userId ?? "?"}`,
    );
  }

  @SubscribeMessage("channel.join")
  async joinChannel(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { channelId?: string },
  ) {
    const organizationId = client.data.organizationId as string | undefined;
    const userId = client.data.userId as string | undefined;
    const channelId = body?.channelId;
    if (!organizationId || !userId || !channelId) {
      return { ok: false, code: "INVALID_PAYLOAD" };
    }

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
      this.logger.warn(
        `channel.join denied user=${userId} channel=${channelId}`,
      );
      return { ok: false, code: "CHANNEL_ACCESS_DENIED" };
    }

    const room = `org:${organizationId}:channel:${channelId}`;
    await client.join(room);
    const joined = client.data.joinedChannels as Set<string> | undefined;
    joined?.add(channelId);

    this.logger.debug(`channel.join ok user=${userId} room=${room}`);
    return { ok: true, channelId, room };
  }

  @SubscribeMessage("channel.leave")
  async leaveChannel(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { channelId?: string },
  ) {
    const organizationId = client.data.organizationId as string | undefined;
    const channelId = body?.channelId;
    if (!organizationId || !channelId) {
      return { ok: false };
    }
    await client.leave(`org:${organizationId}:channel:${channelId}`);
    const joined = client.data.joinedChannels as Set<string> | undefined;
    joined?.delete(channelId);
    return { ok: true, channelId };
  }

  @SubscribeMessage("presence.ping")
  presencePing(@ConnectedSocket() client: Socket) {
    return {
      ok: true,
      at: new Date().toISOString(),
      userId: client.data.userId,
      orgId: client.data.organizationId,
    };
  }
}
