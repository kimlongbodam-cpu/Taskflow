"use client";

import { io, type Socket as IoSocket } from "socket.io-client";
import { readSession } from "@/platform/auth/session";
import { NativeSocket } from "./native-socket";

/** socket.io (Nest backend) or a plain WebSocket (Cloudflare Workers backend). */
type Socket = IoSocket | NativeSocket;
const TRANSPORT = process.env.NEXT_PUBLIC_REALTIME_TRANSPORT === "ws" ? "ws" : "socket.io";

export type RealtimeEnvelope<T = unknown> = {
  eventId: string;
  orgId: string;
  occurredAt: string;
  type: string;
  data: T;
};

/** Base server URL (no namespace path). Namespace is passed separately. */
const WS_BASE =
  process.env.NEXT_PUBLIC_WS_BASE_URL ??
  (process.env.NEXT_PUBLIC_WS_URL
    ? process.env.NEXT_PUBLIC_WS_URL.replace(/\/realtime\/?$/, "")
    : "http://localhost:4000");

const NAMESPACE = "/realtime";

let socket: Socket | null = null;
let activeChannelId: string | null = null;
const seenEvents = new Set<string>();
const handlers = new Map<string, Set<(payload: RealtimeEnvelope<unknown>) => void>>();

function getAuth() {
  const session = readSession();
  if (!session.accessToken || !session.organizationId) return null;
  return {
    token: session.accessToken,
    organizationId: session.organizationId,
  };
}

function wireCoreListeners(s: Socket) {
  s.on("connect", () => {
    // Re-join channel after reconnect
    if (activeChannelId) {
      s.emit("channel.join", { channelId: activeChannelId }, (ack: unknown) => {
        // eslint-disable-next-line no-console
        console.debug("[realtime] re-joined channel", activeChannelId, ack);
      });
    }
    // eslint-disable-next-line no-console
    console.debug("[realtime] connected", s.id);
  });

  s.on("disconnect", (reason) => {
    // eslint-disable-next-line no-console
    console.debug("[realtime] disconnected", reason);
  });

  s.on("connect_error", (err) => {
    // eslint-disable-next-line no-console
    console.warn("[realtime] connect_error", (err as Error).message);
  });

  s.on("realtime.ready", (payload) => {
    // eslint-disable-next-line no-console
    console.debug("[realtime] ready", payload);
  });

  s.on("error", (payload) => {
    // eslint-disable-next-line no-console
    console.warn("[realtime] server error", payload);
  });
}

export function getSocket() {
  return socket;
}

export function connectRealtime() {
  const auth = getAuth();
  if (!auth) {
    disconnectRealtime();
    return null;
  }

  if (socket) {
    const sameAuth =
      (socket.auth as { token?: string; organizationId?: string })?.token ===
        auth.token &&
      (socket.auth as { organizationId?: string })?.organizationId ===
        auth.organizationId;

    if (sameAuth) {
      if (!socket.connected && !socket.active) {
        socket.connect();
      }
      return socket;
    }

    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
  }

  socket =
    TRANSPORT === "ws"
      ? new NativeSocket(`${WS_BASE.replace(/^http/, "ws")}${NAMESPACE}`, auth)
      : io(`${WS_BASE}${NAMESPACE}`, {
          path: "/socket.io",
          transports: ["websocket", "polling"],
          autoConnect: true,
          reconnection: true,
          reconnectionAttempts: Infinity,
          reconnectionDelay: 1000,
          auth,
        });

  wireCoreListeners(socket);

  // Re-bind registered event handlers on new socket instance
  for (const [type, set] of handlers.entries()) {
    for (const handler of set) {
      socket.on(type, handler as (...args: unknown[]) => void);
    }
  }

  return socket;
}

export function disconnectRealtime() {
  activeChannelId = null;
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
  }
  seenEvents.clear();
}

export function joinChannel(channelId: string) {
  activeChannelId = channelId;
  const s = connectRealtime();
  if (!s) return;

  const doJoin = () => {
    s.emit("channel.join", { channelId }, (ack: unknown) => {
      // eslint-disable-next-line no-console
      console.debug("[realtime] channel.join", channelId, ack);
    });
  };

  if (s.connected) {
    doJoin();
  } else {
    s.once("connect", doJoin);
  }
}

export function leaveChannel(channelId: string) {
  if (activeChannelId === channelId) {
    activeChannelId = null;
  }
  socket?.emit("channel.leave", { channelId });
}

export function onRealtimeEvent<T>(
  type: string,
  handler: (payload: RealtimeEnvelope<T>) => void,
) {
  const wrapped = (payload: RealtimeEnvelope<T>) => {
    if (payload?.eventId) {
      if (seenEvents.has(payload.eventId)) return;
      seenEvents.add(payload.eventId);
      if (seenEvents.size > 500) {
        const first = seenEvents.values().next().value;
        if (first) seenEvents.delete(first);
      }
    }
    handler(payload);
  };

  if (!handlers.has(type)) {
    handlers.set(type, new Set());
  }
  handlers
    .get(type)!
    .add(wrapped as (payload: RealtimeEnvelope<unknown>) => void);

  const s = connectRealtime();
  s?.on(type, wrapped as (...args: unknown[]) => void);

  return () => {
    handlers
      .get(type)
      ?.delete(wrapped as (payload: RealtimeEnvelope<unknown>) => void);
    socket?.off(type, wrapped as (...args: unknown[]) => void);
  };
}

export function isRealtimeConnected() {
  return Boolean(socket?.connected);
}
