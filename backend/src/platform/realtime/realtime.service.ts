import { Injectable, Logger } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { Namespace } from "socket.io";

export type RealtimeEnvelope<T = unknown> = {
  eventId: string;
  orgId: string;
  occurredAt: string;
  type: string;
  data: T;
};

@Injectable()
export class RealtimeService {
  private readonly logger = new Logger(RealtimeService.name);
  private namespace: Namespace | null = null;

  attachServer(namespace: Namespace) {
    this.namespace = namespace;
    this.logger.log(
      `RealtimeService attached namespace=${namespace?.name ?? "?"}`,
    );
  }

  emitToOrganization<T>(organizationId: string, type: string, data: T) {
    this.emit(`org:${organizationId}`, type, organizationId, data);
  }

  emitToChannel<T>(
    organizationId: string,
    channelId: string,
    type: string,
    data: T,
  ) {
    this.emit(
      `org:${organizationId}:channel:${channelId}`,
      type,
      organizationId,
      data,
    );
  }

  emitToUser<T>(
    organizationId: string,
    userId: string,
    type: string,
    data: T,
  ) {
    this.emit(
      `org:${organizationId}:user:${userId}`,
      type,
      organizationId,
      data,
    );
  }

  private emit<T>(
    room: string,
    type: string,
    organizationId: string,
    data: T,
  ) {
    if (!this.namespace) {
      this.logger.warn(`Skip emit ${type} — namespace not ready`);
      return;
    }
    const payload: RealtimeEnvelope<T> = {
      eventId: randomUUID(),
      orgId: organizationId,
      occurredAt: new Date().toISOString(),
      type,
      data,
    };
    this.namespace.to(room).emit(type, payload);
    this.logger.debug(`emit ${type} → ${room}`);
  }
}
