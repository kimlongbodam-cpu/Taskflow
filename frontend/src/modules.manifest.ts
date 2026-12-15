import type { IconName } from "@/shared/components/icon";
import type { ModuleId } from "@/platform/types";

export interface AppModuleDefinition {
  id: ModuleId;
  label: string;
  icon: IconName;
  /** App Router path, e.g. /dashboard */
  href: string;
}

/** Sidebar navigation. Add a screen = folder under features/ + entry here + app/(app)/<route>/page.tsx */
export const appModules: AppModuleDefinition[] = [
  { id: "dashboard", label: "Việc của tôi", icon: "dashboard", href: "/dashboard" },
  { id: "tasks", label: "Tất cả task", icon: "tasks", href: "/tasks" },
  { id: "projects", label: "Dự án", icon: "projects", href: "/projects" },
  { id: "settings", label: "Thành viên & cài đặt", icon: "settings", href: "/settings" },
];

export function getModuleByPathname(pathname: string) {
  const normalized =
    pathname.endsWith("/") && pathname.length > 1 ? pathname.slice(0, -1) : pathname;
  return (
    appModules.find((m) => m.href === normalized) ??
    appModules.find((m) => normalized.startsWith(`${m.href}/`))
  );
}
