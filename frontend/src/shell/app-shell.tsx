"use client";

import {
  getEnabledModules,
  getModuleByPathname,
  NAV_GROUP_LABELS,
  type NavGroupId,
} from "@/modules.manifest";
import { useAuth } from "@/platform/auth/auth-provider";
import { useRealtime } from "@/platform/realtime/realtime-provider";
import { personFromUser } from "@/platform/tasks/map-task";
import type { OrganizationRole } from "@/platform/types";
import { Icon } from "@/shared/components/icon";
import { Avatar } from "@/shared/components/ui";
import { TaskEditModal } from "@/features/tasks/task-edit-modal";
import { TaskModal } from "@/features/tasks/task-modal";
import { useWorkspace } from "@/shell/workspace-provider";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";

const NAV_GROUP_ORDER: NavGroupId[] = ["work", "collab", "system"];

/** Primary destinations shown in the mobile bottom bar (rest live in the drawer). */
const BOTTOM_NAV_IDS = ["dashboard", "tasks", "calendar", "chat"] as const;

function isoWeek(date: Date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

function weekChipLabel(date: Date) {
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  return `Tuần ${isoWeek(date)} · ${dd}/${mm}`;
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    user,
    organizationName,
    memberships,
    organizationId,
    setOrganizationId,
    logout,
  } = useAuth();
  const {
    toastMessage,
    showToast,
    modalOpen,
    openCreateTask,
    closeCreateTask,
    createTask,
    members,
    projects,
    defaultTaskProjectId,
    editingTask,
    closeEditTask,
    patchEditingTask,
    updateTask,
    deleteTask,
  } = useWorkspace();
  const {
    connected,
    notifications,
    unreadCount,
    markRead,
    markAllRead,
  } = useRealtime();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [weekChip, setWeekChip] = useState("");

  useEffect(() => {
    // Client-only to avoid SSR/locale hydration mismatch.
    setWeekChip(weekChipLabel(new Date()));
  }, []);

  useEffect(() => {
    if (!notifOpen) return;
    function onDocClick(event: MouseEvent) {
      const target = event.target as HTMLElement;
      if (!target.closest?.(".notification-popover-root")) {
        setNotifOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [notifOpen]);

  const modules = useMemo(() => getEnabledModules(), []);
  const activeModule = getModuleByPathname(pathname);
  const isChat = activeModule?.id === "chat";

  const navGroups = useMemo(() => {
    return NAV_GROUP_ORDER.map((groupId) => ({
      id: groupId,
      label: NAV_GROUP_LABELS[groupId],
      items: modules.filter((module) => module.navGroup === groupId),
    })).filter((group) => group.items.length > 0);
  }, [modules]);

  const bottomNavItems = useMemo(
    () =>
      BOTTOM_NAV_IDS.map((id) => modules.find((module) => module.id === id)).filter(
        (module): module is NonNullable<typeof module> => Boolean(module),
      ),
    [modules],
  );

  const runningProjects = useMemo(
    () =>
      projects
        .filter((project) => project.health !== "done" && project.status !== "DONE")
        .slice(0, 5),
    [projects],
  );

  const roleLabel = useMemo(() => {
    const role = memberships.find((m) => m.organization.id === organizationId)?.role;
    if (!role) return user?.email ?? "";
    const labels: Record<OrganizationRole, string> = {
      ADMIN: "Quản trị viên",
      MANAGER: "Quản lý dự án",
      MEMBER: "Thành viên",
    };
    return labels[role] ?? role;
  }, [memberships, organizationId, user?.email]);

  const currentUserPerson = user
    ? personFromUser(user)
    : personFromUser({ id: "guest", name: "Guest" });

  async function handleLogout() {
    await logout();
    router.replace("/login");
  }

  function cycleOrganization() {
    if (memberships.length <= 1) {
      showToast(
        memberships.length === 1
          ? `Đang ở ${organizationName}`
          : "Bạn chưa thuộc tổ chức nào",
      );
      return;
    }
    const ids = memberships.map((item) => item.organization.id);
    const index = organizationId ? ids.indexOf(organizationId) : -1;
    const next = ids[(index + 1) % ids.length];
    if (next) {
      setOrganizationId(next);
      const name = memberships.find((m) => m.organization.id === next)
        ?.organization.name;
      showToast(`Đã chuyển sang ${name ?? "tổ chức khác"}`);
    }
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar${mobileNavOpen ? " mobile-open" : ""}`}>
        <button
          type="button"
          className="brand"
          onClick={cycleOrganization}
          title="Chuyển tổ chức"
        >
          <span className="brand-mark">T</span>
          <span className="brand-copy">
            <strong>TeamFlow</strong>
            <small>{organizationName ?? "Chọn tổ chức"}</small>
          </span>
          {memberships.length > 1 ? <Icon name="chevron" size={14} /> : null}
        </button>

        <div className="sidebar-scroll">
          <nav aria-label="Điều hướng chính">
            {navGroups.map((group) => (
              <div className="nav-group" key={group.id}>
                {group.id !== "work" ? (
                  <span className="nav-label">{group.label}</span>
                ) : null}
                {group.items.map((item) => {
                  const active = pathname === item.href;
                  return (
                    <Link
                      className={`nav-item${active ? " active" : ""}`}
                      key={item.id}
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      onClick={() => setMobileNavOpen(false)}
                    >
                      <Icon name={item.icon} />
                      <span>{item.label}</span>
                      {item.badge ? (
                        <i className={item.badgeTone === "ai" ? "ai-badge" : ""}>
                          {item.badge}
                        </i>
                      ) : null}
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>

          {runningProjects.length > 0 ? (
            <div className="sidebar-projects">
              <span className="nav-label">Dự án đang chạy</span>
              <div>
                {runningProjects.map((project) => (
                  <Link
                    key={project.id}
                    className="sidebar-project"
                    href={`/projects/${project.id}`}
                    onClick={() => setMobileNavOpen(false)}
                  >
                    <span>
                      <span className={`project-dot ${project.health}`} aria-hidden="true" />
                      <span>{project.name}</span>
                    </span>
                    <span className="mono">{project.progress}%</span>
                  </Link>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        <div className="sidebar-footer">
          <button
            type="button"
            className="profile-card"
            onClick={() => {
              setMobileNavOpen(false);
              router.push("/settings");
            }}
          >
            <Avatar person={currentUserPerson} />
            <span>
              <strong>{user?.name ?? "—"}</strong>
              <small>{roleLabel}</small>
            </span>
          </button>
          <button
            type="button"
            className="icon-button sidebar-logout"
            aria-label="Đăng xuất"
            title="Đăng xuất"
            onClick={() => void handleLogout()}
          >
            <Icon name="logout" size={18} />
          </button>
        </div>
      </aside>

      {mobileNavOpen ? (
        <button
          type="button"
          className="nav-scrim"
          aria-label="Đóng menu"
          onClick={() => setMobileNavOpen(false)}
        />
      ) : null}

      <main className="workspace">
        <header className="topbar">
          <div className="topbar-title">
            <span className="brand-mark topbar-brand" aria-hidden="true">
              T
            </span>
            <h1>{activeModule?.label ?? "TeamFlow"}</h1>
            {weekChip ? <span className="chip-mono">{weekChip}</span> : null}
          </div>
          <div className="topbar-actions">
            <label className="global-search">
              <Icon name="search" size={18} />
              <input
                type="search"
                placeholder="Tìm công việc, mã task..."
                aria-label="Tìm công việc"
              />
            </label>
            <div className="notification-popover-root">
              <button
                type="button"
                className="icon-button notification-button"
                aria-label="Thông báo"
                onClick={() => setNotifOpen((open) => !open)}
                title={
                  connected
                    ? "Realtime đã kết nối"
                    : "Realtime đang kết nối lại…"
                }
              >
                <Icon name="bell" size={19} />
                {unreadCount > 0 ? (
                  <span className="notification-badge">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                ) : null}
              </button>
              {notifOpen ? (
                <div className="notification-popover">
                  <header>
                    <strong>Thông báo</strong>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => void markAllRead()}
                    >
                      Đọc tất cả
                    </button>
                  </header>
                  <div className="notification-list">
                    {notifications.length === 0 ? (
                      <p className="field-hint">Chưa có thông báo.</p>
                    ) : (
                      notifications.map((item) => (
                        <button
                          type="button"
                          key={item.id}
                          className={`notification-item${item.readAt ? "" : " unread"}`}
                          onClick={() => {
                            if (!item.readAt) void markRead(item.id);
                            const taskId = item.payload?.taskId;
                            if (typeof taskId === "string") {
                              router.push("/tasks");
                              setNotifOpen(false);
                            }
                          }}
                        >
                          <strong>{item.title}</strong>
                          <span>{item.body}</span>
                          <small>
                            {new Date(item.createdAt).toLocaleString("vi-VN")}
                          </small>
                        </button>
                      ))
                    )}
                  </div>
                  <footer>
                    <small>
                      {connected ? "● Live" : "○ Offline"} · Socket /realtime
                    </small>
                  </footer>
                </div>
              ) : null}
            </div>
            <button
              type="button"
              className="button button-primary topbar-create"
              onClick={() => openCreateTask()}
            >
              <Icon name="plus" size={18} />
              <span>Tạo công việc</span>
            </button>
          </div>
        </header>

        <div className={`content-area${isChat ? " chat-active" : ""}`}>
          {children}
        </div>

        <nav className="bottom-nav" aria-label="Điều hướng nhanh">
          {bottomNavItems.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.id}
                href={item.href}
                className={active ? "active" : undefined}
                aria-current={active ? "page" : undefined}
              >
                <Icon name={item.icon} size={22} />
                <span>{item.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            className={mobileNavOpen ? "active" : undefined}
            onClick={() => setMobileNavOpen((current) => !current)}
          >
            <Icon name="menu" size={22} />
            <span>Thêm</span>
          </button>
        </nav>
      </main>

      <TaskModal
        open={modalOpen}
        onClose={closeCreateTask}
        onCreate={createTask}
        members={members}
        projects={projects}
        defaultProjectId={defaultTaskProjectId}
      />
      <TaskEditModal
        open={Boolean(editingTask)}
        task={editingTask}
        members={members}
        projects={projects}
        onClose={closeEditTask}
        onSave={updateTask}
        onDelete={deleteTask}
        onToast={showToast}
        onTaskLocalUpdate={patchEditingTask}
      />
      <div className={`toast${toastMessage ? " visible" : ""}`}>
        <Icon name="check" size={16} />
        {toastMessage}
      </div>
    </div>
  );
}
