import { ApiError } from "@/platform/api/api-client";

/**
 * Human-readable toast/login message from any thrown value.
 * Appends short `code · requestId` for 5xx (and optionally all errors in dev)
 * so support can grep backend logs.
 */
export function formatApiError(
  error: unknown,
  fallback = "Đã xảy ra lỗi",
  options?: { alwaysShowMeta?: boolean },
): string {
  if (!(error instanceof ApiError)) {
    if (error instanceof Error && error.message) return error.message;
    return fallback;
  }

  const base = error.message?.trim() || fallback;
  const showMeta =
    options?.alwaysShowMeta ||
    error.status >= 500 ||
    error.code === "INTERNAL_ERROR" ||
    error.code === "NETWORK_ERROR" ||
    process.env.NODE_ENV === "development";

  if (!showMeta) return base;

  const parts: string[] = [];
  if (error.code) parts.push(error.code);
  if (error.requestId) parts.push(shortId(error.requestId));
  if (parts.length === 0) return base;
  return `${base} (${parts.join(" · ")})`;
}

function shortId(id: string) {
  return id.length > 12 ? id.slice(0, 8) : id;
}

/** Log structured client-side error for DevTools (does not replace toast). */
export function logApiError(error: unknown, context?: string) {
  if (!(error instanceof ApiError)) {
    // eslint-disable-next-line no-console
    console.warn(`[api]${context ? ` ${context}` : ""}`, error);
    return;
  }
  // eslint-disable-next-line no-console
  console.warn(`[api]${context ? ` ${context}` : ""}`, {
    code: error.code,
    status: error.status,
    requestId: error.requestId,
    message: error.message,
    details: error.details,
  });
}
