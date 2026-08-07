"use client";

import { ApiError } from "@/platform/api/api-client";
import { fetchMe, loginRequest, logoutRequest } from "@/platform/api/auth-api";
import {
  clearSession,
  readSession,
  writeOrganizationId,
  writeTokens,
  writeUser,
} from "@/platform/auth/session";
import type { AuthUser, Membership, OrganizationRole } from "@/platform/types";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

interface AuthContextValue {
  ready: boolean;
  isAuthenticated: boolean;
  user: AuthUser | null;
  organizationId: string | null;
  organizationName: string | null;
  role: OrganizationRole | null;
  memberships: Membership[];
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  setOrganizationId: (organizationId: string) => void;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [organizationId, setOrganizationIdState] = useState<string | null>(
    null,
  );
  const [memberships, setMemberships] = useState<Membership[]>([]);

  const applyMe = useCallback(
    (me: {
      id: string;
      email: string;
      name: string;
      memberships: Membership[];
    }) => {
      const nextUser = { id: me.id, email: me.email, name: me.name };
      setUser(nextUser);
      writeUser(nextUser);
      const active = me.memberships.filter(
        (item) =>
          item.status === "ACTIVE" &&
          (!item.organization.status ||
            item.organization.status === "ACTIVE"),
      );
      setMemberships(active);

      const storedOrg = readSession().organizationId;
      const preferred =
        active.find((item) => item.organization.id === storedOrg) ??
        active[0] ??
        null;
      if (preferred) {
        setOrganizationIdState(preferred.organization.id);
        writeOrganizationId(preferred.organization.id);
      } else {
        setOrganizationIdState(null);
      }
    },
    [],
  );

  const refreshProfile = useCallback(async () => {
    const { accessToken } = readSession();
    if (!accessToken) {
      setUser(null);
      setMemberships([]);
      setOrganizationIdState(null);
      return;
    }
    const { data } = await fetchMe(accessToken);
    applyMe(data);
  }, [applyMe]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const session = readSession();
        if (!session.accessToken) {
          if (!cancelled) setReady(true);
          return;
        }
        await refreshProfile();
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          clearSession();
        }
        if (!cancelled) {
          setUser(null);
          setMemberships([]);
          setOrganizationIdState(null);
        }
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshProfile]);

  const login = useCallback(
    async (email: string, password: string) => {
      const { data: tokens } = await loginRequest(email, password);
      writeTokens(tokens);
      const { data: me } = await fetchMe(tokens.accessToken);
      applyMe(me);
    },
    [applyMe],
  );

  const logout = useCallback(async () => {
    const { refreshToken } = readSession();
    try {
      if (refreshToken) await logoutRequest(refreshToken);
    } catch {
      // ignore network errors on logout
    } finally {
      clearSession();
      setUser(null);
      setMemberships([]);
      setOrganizationIdState(null);
    }
  }, []);

  const setOrganizationId = useCallback((nextId: string) => {
    writeOrganizationId(nextId);
    setOrganizationIdState(nextId);
  }, []);

  const activeMembership = memberships.find(
    (item) => item.organization.id === organizationId,
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      ready,
      isAuthenticated: Boolean(user && organizationId),
      user,
      organizationId,
      organizationName: activeMembership?.organization.name ?? null,
      role: activeMembership?.role ?? null,
      memberships,
      login,
      logout,
      setOrganizationId,
      refreshProfile,
    }),
    [
      ready,
      user,
      organizationId,
      activeMembership,
      memberships,
      login,
      logout,
      setOrganizationId,
      refreshProfile,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
