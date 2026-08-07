import type { IconName } from "@/shared/components/icon";
import type { ModuleId } from "@/platform/types";

export type NavGroupId = "work" | "collab" | "system";

export interface AppModuleDefinition {
  id: ModuleId;
  label: string;
  icon: IconName;
  /** App Router path, e.g. /dashboard */
  href: string;
  navGroup: NavGroupId;
  /** Badge text in sidebar (mock for now) */
  badge?: string;
  /** Highlight badge with AI style */
  badgeTone?: "default" | "ai";
  /**
   * When false, shell hides nav + route can 404 later.
   * Super-app: drive this from tenant plan / feature flags.
   */
  enabled: boolean;
}

export const NAV_GROUP_LABELS: Record<NavGroupId, string> = {
  work: "Làm việc",
  collab: "Cộng tác",
  system: "Hệ thống",
};

/**
 * Single registry of product modules for the super-app shell.
 * Add a feature = folder under features/ + entry here + app/(app)/<route>/page.tsx
 */
export const appModules: AppModuleDefinition[] = [
  {
    id: "dashboard",
    label: "Tổng quan",
    icon: "dashboard",
    href: "/dashboard",
    navGroup: "work",
    enabled: true,
  },
  {
    id: "tasks",
    label: "Công việc",
    icon: "tasks",
    href: "/tasks",
    navGroup: "work",
    badge: "2",
    enabled: true,
  },
  {
    id: "projects",
    label: "Dự án",
    icon: "projects",
    href: "/projects",
    navGroup: "work",
    badge: "1",
    enabled: true,
  },
  {
    id: "calendar",
    label: "Lịch",
    icon: "calendar",
    href: "/calendar",
    navGroup: "work",
    enabled: true,
  },
  {
    id: "chat",
    label: "Trò chuyện",
    icon: "chat",
    href: "/chat",
    navGroup: "collab",
    badge: "5",
    enabled: true,
  },
  {
    id: "ai",
    label: "AI & nhắc việc",
    icon: "sparkles",
    href: "/ai",
    navGroup: "collab",
    badge: "4",
    badgeTone: "ai",
    enabled: true,
  },
  {
    id: "reports",
    label: "Báo cáo",
    icon: "reports",
    href: "/reports",
    navGroup: "collab",
    enabled: true,
  },
  {
    id: "settings",
    label: "Cài đặt",
    icon: "settings",
    href: "/settings",
    navGroup: "system",
    enabled: true,
  },
];

export function getEnabledModules() {
  return appModules.filter((module) => module.enabled);
}

export function getModuleById(id: ModuleId) {
  return appModules.find((module) => module.id === id);
}

export function getModuleByPathname(pathname: string) {
  const normalized = pathname.endsWith("/") && pathname.length > 1
    ? pathname.slice(0, -1)
    : pathname;
  return getEnabledModules().find((module) => module.href === normalized);
}
