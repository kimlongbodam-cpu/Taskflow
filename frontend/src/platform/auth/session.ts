import type { AuthUser, TokenPair } from "@/platform/types";

const ACCESS_KEY = "teamflow.accessToken";
const REFRESH_KEY = "teamflow.refreshToken";
const ORG_KEY = "teamflow.organizationId";
const USER_KEY = "teamflow.user";

export interface SessionSnapshot {
  accessToken: string | null;
  refreshToken: string | null;
  organizationId: string | null;
  user: AuthUser | null;
}

function canUseStorage() {
  return typeof window !== "undefined" && typeof localStorage !== "undefined";
}

export function readSession(): SessionSnapshot {
  if (!canUseStorage()) {
    return {
      accessToken: null,
      refreshToken: null,
      organizationId: null,
      user: null,
    };
  }
  let user: AuthUser | null = null;
  try {
    const raw = localStorage.getItem(USER_KEY);
    user = raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    user = null;
  }
  return {
    accessToken: localStorage.getItem(ACCESS_KEY),
    refreshToken: localStorage.getItem(REFRESH_KEY),
    organizationId: localStorage.getItem(ORG_KEY),
    user,
  };
}

export function writeTokens(tokens: TokenPair) {
  if (!canUseStorage()) return;
  localStorage.setItem(ACCESS_KEY, tokens.accessToken);
  localStorage.setItem(REFRESH_KEY, tokens.refreshToken);
}

export function writeUser(user: AuthUser) {
  if (!canUseStorage()) return;
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function writeOrganizationId(organizationId: string) {
  if (!canUseStorage()) return;
  localStorage.setItem(ORG_KEY, organizationId);
}

export function clearSession() {
  if (!canUseStorage()) return;
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
  localStorage.removeItem(ORG_KEY);
  localStorage.removeItem(USER_KEY);
}
