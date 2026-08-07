"use client";

import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type ApiNotification,
} from "@/platform/api/notifications-api";
import { useAuth } from "@/platform/auth/auth-provider";
import {
  connectRealtime,
  disconnectRealtime,
  onRealtimeEvent,
} from "@/platform/realtime/socket";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

interface RealtimeContextValue {
  connected: boolean;
  notifications: ApiNotification[];
  unreadCount: number;
  refreshNotifications: () => Promise<void>;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  pushLocal: (item: ApiNotification) => void;
}

const RealtimeContext = createContext<RealtimeContextValue | null>(null);

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated, organizationId } = useAuth();
  const [connected, setConnected] = useState(false);
  const [notifications, setNotifications] = useState<ApiNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const refreshNotifications = useCallback(async () => {
    if (!isAuthenticated || !organizationId) return;
    try {
      const { data } = await listNotifications(30);
      setNotifications(data.items);
      setUnreadCount(data.unreadCount);
    } catch {
      // ignore while offline
    }
  }, [isAuthenticated, organizationId]);

  useEffect(() => {
    if (!isAuthenticated || !organizationId) {
      disconnectRealtime();
      setConnected(false);
      setNotifications([]);
      setUnreadCount(0);
      return;
    }

    const socket = connectRealtime();
    if (!socket) return;

    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    if (socket.connected) setConnected(true);

    void refreshNotifications();

    const offNotif = onRealtimeEvent<ApiNotification>(
      "notification.created",
      (payload) => {
        setNotifications((current) => {
          if (current.some((item) => item.id === payload.data.id)) {
            return current;
          }
          return [payload.data, ...current].slice(0, 50);
        });
        setUnreadCount((count) => count + (payload.data.readAt ? 0 : 1));
      },
    );

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      offNotif();
    };
  }, [isAuthenticated, organizationId, refreshNotifications]);

  const markRead = useCallback(async (id: string) => {
    await markNotificationRead(id);
    setNotifications((current) =>
      current.map((item) =>
        item.id === id
          ? { ...item, readAt: item.readAt ?? new Date().toISOString() }
          : item,
      ),
    );
    setUnreadCount((count) => Math.max(0, count - 1));
  }, []);

  const markAllRead = useCallback(async () => {
    await markAllNotificationsRead();
    setNotifications((current) =>
      current.map((item) => ({
        ...item,
        readAt: item.readAt ?? new Date().toISOString(),
      })),
    );
    setUnreadCount(0);
  }, []);

  const pushLocal = useCallback((item: ApiNotification) => {
    setNotifications((current) => [item, ...current].slice(0, 50));
    if (!item.readAt) setUnreadCount((count) => count + 1);
  }, []);

  const value = useMemo(
    () => ({
      connected,
      notifications,
      unreadCount,
      refreshNotifications,
      markRead,
      markAllRead,
      pushLocal,
    }),
    [
      connected,
      notifications,
      unreadCount,
      refreshNotifications,
      markRead,
      markAllRead,
      pushLocal,
    ],
  );

  return (
    <RealtimeContext.Provider value={value}>
      {children}
    </RealtimeContext.Provider>
  );
}

export function useRealtime() {
  const ctx = useContext(RealtimeContext);
  if (!ctx) {
    throw new Error("useRealtime must be used within RealtimeProvider");
  }
  return ctx;
}
