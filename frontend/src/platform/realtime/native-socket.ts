"use client";

/**
 * Minimal socket.io-like client over a plain WebSocket, used when the API runs on
 * Cloudflare Workers (Durable Object hub). Implements only what socket.ts relies on.
 *
 * Wire format: client → { event, data, ackId? }; server → { event, payload } | { ack, data }.
 */
type Listener = (...args: unknown[]) => void;

export class NativeSocket {
  connected = false;
  active = false;
  id: string | undefined;
  private ws: WebSocket | null = null;
  private listeners = new Map<string, Set<Listener>>();
  private acks = new Map<number, Listener>();
  private nextAck = 1;
  private retry = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private closedByUser = false;

  constructor(
    private readonly url: string,
    public auth: { token: string; organizationId: string },
  ) {
    this.connect();
  }

  connect() {
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) return this;
    this.closedByUser = false;
    this.active = true;
    const q = new URLSearchParams({ token: this.auth.token, organizationId: this.auth.organizationId });
    const ws = new WebSocket(`${this.url}?${q}`);
    this.ws = ws;
    ws.onopen = () => {
      this.connected = true;
      this.retry = 0;
      this.id = crypto.randomUUID();
      this.heartbeat = setInterval(() => ws.readyState === WebSocket.OPEN && ws.send("ping"), 30_000);
      this.fire("connect");
    };
    ws.onmessage = (e) => {
      if (e.data === "pong") return;
      let msg: { event?: string; payload?: unknown; ack?: number; data?: unknown };
      try {
        msg = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (msg.ack !== undefined) {
        this.acks.get(msg.ack)?.(msg.data);
        this.acks.delete(msg.ack);
      } else if (msg.event) {
        this.fire(msg.event, msg.payload);
      }
    };
    ws.onerror = () => this.fire("connect_error", new Error("WebSocket error"));
    ws.onclose = (e) => {
      const was = this.connected;
      this.connected = false;
      if (this.heartbeat) clearInterval(this.heartbeat);
      if (was) this.fire("disconnect", e.reason || "transport close");
      if (!this.closedByUser) {
        const delay = Math.min(1000 * 2 ** this.retry++, 15_000);
        this.timer = setTimeout(() => this.connect(), delay);
      } else {
        this.active = false;
      }
    };
    return this;
  }

  disconnect() {
    this.closedByUser = true;
    this.active = false;
    if (this.timer) clearTimeout(this.timer);
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.ws?.close(1000, "client disconnect");
    this.ws = null;
    this.connected = false;
    return this;
  }

  on(event: string, fn: Listener) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event)!.add(fn);
    return this;
  }

  once(event: string, fn: Listener) {
    const wrapped: Listener = (...args) => {
      this.off(event, wrapped);
      fn(...args);
    };
    return this.on(event, wrapped);
  }

  off(event: string, fn?: Listener) {
    if (!fn) this.listeners.delete(event);
    else this.listeners.get(event)?.delete(fn);
    return this;
  }

  removeAllListeners() {
    this.listeners.clear();
    return this;
  }

  emit(event: string, data?: unknown, ack?: Listener) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return this;
    const msg: { event: string; data?: unknown; ackId?: number } = { event, data };
    if (ack) {
      msg.ackId = this.nextAck++;
      this.acks.set(msg.ackId, ack);
    }
    this.ws.send(JSON.stringify(msg));
    return this;
  }

  private fire(event: string, ...args: unknown[]) {
    for (const fn of [...(this.listeners.get(event) ?? [])]) fn(...args);
  }
}
