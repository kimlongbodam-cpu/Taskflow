import { clearSession, readSession, writeTokens } from "@/platform/auth/session";
import type { TokenPair } from "@/platform/types";

interface ApiMeta {
  requestId: string;
  nextCursor?: string;
}

export interface ApiResponse<T> {
  data: T;
  meta: ApiMeta;
}

interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
  meta?: Partial<ApiMeta>;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly status: number,
    public readonly requestId?: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function newClientRequestId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `fe-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

interface RequestOptions extends Omit<RequestInit, "body"> {
  organizationId?: string | null;
  accessToken?: string | null;
  idempotencyKey?: string;
  body?: unknown;
  /** Skip auto attach from session */
  skipAuth?: boolean;
  /** Internal: avoid infinite refresh loop */
  _retried?: boolean;
}

/**
 * The Worker serves both the app and the API, so the API is same-origin by default.
 * For `next dev`, point it at `wrangler dev` with NEXT_PUBLIC_API_BASE_URL (see .env.development).
 */
export const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || "/api/v1";

let refreshPromise: Promise<TokenPair | null> | null = null;

async function refreshAccessToken(): Promise<TokenPair | null> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    const { refreshToken } = readSession();
    if (!refreshToken) return null;
    try {
      const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ refreshToken }),
      });
      if (!response.ok) {
        clearSession();
        return null;
      }
      const json = (await response.json()) as ApiResponse<TokenPair>;
      writeTokens(json.data);
      return json.data;
    } catch {
      return null;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
): Promise<ApiResponse<T>> {
  const session = readSession();
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");

  if (options.body !== undefined) {
    headers.set("Content-Type", "application/json");
  }

  const organizationId =
    options.organizationId === undefined
      ? session.organizationId
      : options.organizationId;
  if (organizationId) {
    headers.set("X-Organization-Id", organizationId);
  }

  const accessToken =
    options.accessToken === undefined
      ? session.accessToken
      : options.accessToken;
  if (!options.skipAuth && accessToken) {
    headers.set("Authorization", `Bearer ${accessToken}`);
  }

  if (options.idempotencyKey) {
    headers.set("Idempotency-Key", options.idempotencyKey);
  }

  // Correlate browser → API logs (backend reuses or accepts X-Request-Id)
  if (!headers.has("X-Request-Id")) {
    headers.set("X-Request-Id", newClientRequestId());
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers,
      body:
        options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new ApiError(
      "Không thể kết nối máy chủ — kiểm tra API (cổng 4000) còn chạy không",
      "NETWORK_ERROR",
      0,
      headers.get("X-Request-Id") ?? undefined,
    );
  }

  if (
    response.status === 401 &&
    !options.skipAuth &&
    !options._retried &&
    !path.startsWith("/auth/")
  ) {
    const tokens = await refreshAccessToken();
    if (tokens) {
      return apiRequest<T>(path, {
        ...options,
        accessToken: tokens.accessToken,
        _retried: true,
      });
    }
  }

  if (!response.ok) {
    const errorBody = (await response.json().catch(() => null)) as
      | ApiErrorBody
      | null;
    const requestId =
      errorBody?.meta?.requestId ??
      response.headers.get("X-Request-Id") ??
      headers.get("X-Request-Id") ??
      undefined;
    throw new ApiError(
      errorBody?.error.message ?? "Không thể kết nối máy chủ",
      errorBody?.error.code ?? "HTTP_ERROR",
      response.status,
      requestId ?? undefined,
      errorBody?.error.details,
    );
  }

  if (response.status === 204) {
    return { data: undefined as T, meta: { requestId: "no-content" } };
  }

  return (await response.json()) as ApiResponse<T>;
}

export function newIdempotencyKey() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
