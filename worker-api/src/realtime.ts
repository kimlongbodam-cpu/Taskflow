import { DurableObject } from "cloudflare:workers";

type Attachment = { userId: string; orgId: string; channels: string[] };
type EmitBody = { room: string; type: string; payload: unknown };

/** Drop-in for backend RealtimeService: forwards events to the org's RealtimeHub Durable Object. */
export class WorkerRealtimeService {
  constructor(
    private readonly ns: DurableObjectNamespace,
    private readonly waitUntil: (p: Promise<unknown>) => void,
  ) {}

  attachServer() {}

  emitToOrganization<T>(organizationId: string, type: string, data: T) {
    this.emit(`org:${organizationId}`, type, organizationId, data);
  }
  emitToChannel<T>(organizationId: string, channelId: string, type: string, data: T) {
    this.emit(`org:${organizationId}:channel:${channelId}`, type, organizationId, data);
  }
  emitToUser<T>(organizationId: string, userId: string, type: string, data: T) {
    this.emit(`org:${organizationId}:user:${userId}`, type, organizationId, data);
  }

  private emit<T>(room: string, type: string, organizationId: string, data: T) {
    const payload = { eventId: crypto.randomUUID(), orgId: organizationId, occurredAt: new Date().toISOString(), type, data };
    const stub = this.ns.get(this.ns.idFromName(organizationId));
    const body: EmitBody = { room, type, payload };
    this.waitUntil(
      stub
        .fetch("https://hub/emit", { method: "POST", body: JSON.stringify(body) })
        .catch((e) => console.error("[realtime] emit failed", e)),
    );
  }
}

/**
 * One hub per organization. Clients speak a tiny JSON protocol:
 *   client → server: { event, data, ackId? }
 *   server → client: { event, payload } | { ack, data }
 */
export class RealtimeHub extends DurableObject<{ DB: D1Database }> {
  constructor(ctx: DurableObjectState, env: { DB: D1Database }) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async fetch(request: Request) {
    const url = new URL(request.url);
    if (url.pathname === "/connect") {
      const userId = request.headers.get("x-user-id")!;
      const orgId = request.headers.get("x-org-id")!;
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server, [`user:${userId}`]);
      server.serializeAttachment({ userId, orgId, channels: [] } satisfies Attachment);
      server.send(JSON.stringify({ event: "realtime.ready", payload: { orgId, userId, socketId: crypto.randomUUID() } }));
      return new Response(null, { status: 101, webSocket: client });
    }
    if (url.pathname === "/emit") {
      const { room, type, payload } = (await request.json()) as EmitBody;
      const msg = JSON.stringify({ event: type, payload });
      const parts = room.split(":"); // org:<id>[:user:<id> | :channel:<id>]
      let targets = this.ctx.getWebSockets();
      if (parts[2] === "user") targets = this.ctx.getWebSockets(`user:${parts[3]}`);
      if (parts[2] === "channel")
        targets = targets.filter((ws) => (ws.deserializeAttachment() as Attachment).channels.includes(parts[3]));
      for (const ws of targets) {
        try {
          ws.send(msg);
        } catch {
          /* socket already closed */
        }
      }
      return new Response(null, { status: 204 });
    }
    return new Response("not found", { status: 404 });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    let msg: { event?: string; data?: { channelId?: string }; ackId?: number };
    try {
      msg = JSON.parse(typeof raw === "string" ? raw : new TextDecoder().decode(raw));
    } catch {
      return;
    }
    const att = ws.deserializeAttachment() as Attachment;
    let result: unknown = { ok: false, code: "UNKNOWN_EVENT" };
    const channelId = msg.data?.channelId;

    if (msg.event === "channel.join") {
      if (!channelId) result = { ok: false, code: "INVALID_PAYLOAD" };
      else {
        const row = await this.env.DB.prepare(
          "SELECT 1 FROM channel_members WHERE organization_id = ? AND channel_id = ? AND user_id = ?",
        )
          .bind(att.orgId, channelId, att.userId)
          .first();
        if (!row) result = { ok: false, code: "CHANNEL_ACCESS_DENIED" };
        else {
          if (!att.channels.includes(channelId)) att.channels.push(channelId);
          ws.serializeAttachment(att);
          result = { ok: true, channelId, room: `org:${att.orgId}:channel:${channelId}` };
        }
      }
    } else if (msg.event === "channel.leave") {
      att.channels = att.channels.filter((c) => c !== channelId);
      ws.serializeAttachment(att);
      result = { ok: true, channelId };
    } else if (msg.event === "presence.ping") {
      result = { ok: true, at: new Date().toISOString(), userId: att.userId, orgId: att.orgId };
    }
    if (msg.ackId !== undefined) ws.send(JSON.stringify({ ack: msg.ackId, data: result }));
  }

  async webSocketClose(ws: WebSocket, code: number) {
    try {
      ws.close(code === 1005 ? 1000 : code, "closed");
    } catch {
      /* already closed */
    }
  }
}
