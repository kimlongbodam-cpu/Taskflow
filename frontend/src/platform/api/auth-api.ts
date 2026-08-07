import { apiRequest } from "@/platform/api/api-client";
import type { MeResponse, TokenPair } from "@/platform/types";

export async function loginRequest(email: string, password: string) {
  return apiRequest<TokenPair>("/auth/login", {
    method: "POST",
    body: { email, password },
    skipAuth: true,
  });
}

export async function logoutRequest(refreshToken: string) {
  return apiRequest<{ loggedOut: boolean }>("/auth/logout", {
    method: "POST",
    body: { refreshToken },
    skipAuth: true,
  });
}

export async function fetchMe(accessToken?: string) {
  return apiRequest<MeResponse>("/me", {
    method: "GET",
    accessToken,
  });
}
