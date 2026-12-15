"use client";

import { appModules, getModuleByPathname } from "@/modules.manifest";
import { useAuth } from "@/platform/auth/auth-provider";
import { useNotifications } from "@/platform/notifications/notifications-provider";
import { personFromUser } from "@/platform/tasks/map-task";
import { Icon } from "@/shared/components/icon";
import { Avatar } from "@/shared/components/ui";
import { TaskEditModal } from "@/features/tasks/task-edit-modal";
import { TaskModal } from "@/features/tasks/task-modal";
import { useWorkspace } from "@/shell/workspace-provider";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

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
    role,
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
    openTaskById,
  } = useWorkspace();
  const { notifications, unreadCount, markRead, markAllRead } =
    useNotifications();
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

  const activeModule = getModuleByPathname(pathname);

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
          : "Bạn chưa thuộc team nào",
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
      showToast(`Đã chuyển sang ${name ?? "team khác"}`);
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
            <Icon name="check" size={18} />
          </span>
          <span>TeamFlow</span>
        </div>
        <nav>
          <div className="nav-group">
            {appModules.map((item) => {
              const active = activeModule?.id === item.id;
              return (
                <Link
                  className={`nav-item${active ? " active" : ""}`}
                  key={item.id}
                  href={item.href}
                  onClick={() => setMobileNavOpen(false)}
                >
                  <Icon name={item.icon} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>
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
            <strong>{organizationName ?? "Chọn team"}</strong>
            <small>{memberships.length > 1 ? "Bấm để đổi team" : "Team của bạn"}</small>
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
          <span className="mobile-view-title">
            {activeModule?.label ?? "TeamFlow"}
          </span>
          <div className="topbar-actions">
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
                              setNotifOpen(false);
                              void openTaskById(taskId);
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
                </div>
              ) : null}
            </div>
            <Avatar person={currentUserPerson} />
          </div>
        </header>

        <div className="content-area">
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
        canDelete={(task) =>
          role === "ADMIN" || role === "MANAGER" || task.creatorId === user?.id
        }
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
