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
import { Icon } from "@/shared/components/icon";
import { Avatar } from "@/shared/components/ui";
import { TaskEditModal } from "@/features/tasks/task-edit-modal";
import { TaskModal } from "@/features/tasks/task-modal";
import { useWorkspace } from "@/shell/workspace-provider";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";

const NAV_GROUP_ORDER: NavGroupId[] = ["work", "collab", "system"];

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
      <button
        type="button"
        className="mobile-nav-button"
        aria-label="Mở menu"
        onClick={() => setMobileNavOpen((current) => !current)}
      >
        <span />
        <span />
        <span />
      </button>

      <aside className={`sidebar${mobileNavOpen ? " mobile-open" : ""}`}>
        <div className="brand">
          <span className="brand-mark">
            <Icon name="sparkles" size={18} />
          </span>
          <span>
            TeamFlow <em>AI</em>
          </span>
        </div>
        <nav>
          {navGroups.map((group) => (
            <div className="nav-group" key={group.id}>
              <span className="nav-label">{group.label}</span>
              {group.items.map((item) => {
                const active = pathname === item.href;
                return (
                  <Link
                    className={`nav-item${active ? " active" : ""}`}
                    key={item.id}
                    href={item.href}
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
        <button
          type="button"
          className="org-switcher"
          onClick={cycleOrganization}
        >
          <span className="org-icon">
            <Icon name="building" size={16} />
          </span>
          <span>
            <strong>{organizationName ?? "Chọn tổ chức"}</strong>
            <small>Organization workspace</small>
          </span>
          <Icon name="chevron" size={14} />
        </button>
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
            <small>{user?.email ?? ""}</small>
          </span>
          <span className="presence-dot" />
        </button>
        <button
          type="button"
          className="sidebar-logout"
          onClick={() => void handleLogout()}
        >
          Đăng xuất
        </button>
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
          <label className="global-search">
            <Icon name="search" size={16} />
            <input placeholder="Tìm task, tin nhắn, người dùng..." />
            <kbd>Ctrl K</kbd>
          </label>
          <span className="mobile-view-title">
            {activeModule?.label ?? "TeamFlow"}
          </span>
          <div className="topbar-actions">
            <button
              type="button"
              className="button button-ai"
              onClick={() => router.push("/ai")}
            >
              <Icon name="sparkles" size={16} /> AI & nhắc việc
            </button>
            <button
              type="button"
              className="button button-primary"
              onClick={() => openCreateTask()}
            >
              <Icon name="plus" size={16} /> Tạo task
            </button>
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
            <Avatar person={currentUserPerson} />
          </div>
        </header>

        <div className={`content-area${isChat ? " chat-active" : ""}`}>
          {children}
        </div>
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
