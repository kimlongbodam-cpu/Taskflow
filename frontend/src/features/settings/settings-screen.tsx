"use client";

import { ApiError } from "@/platform/api/api-client";
import {
  fetchCurrentOrganization,
  fetchMembers,
  inviteMember,
  updateCurrentOrganization,
  updateMember,
} from "@/platform/api/org-api";
import { personFromUser } from "@/platform/tasks/map-task";
import { ApiKeysPanel } from "@/features/settings/api-keys-panel";
import type {
  MembershipStatusApi,
  OrganizationInfo,
  OrganizationRole,
  OrgMember,
} from "@/platform/types";
import { Icon } from "@/shared/components/icon";
import { Avatar, PageHeading, StatusBadge } from "@/shared/components/ui";
import { useCallback, useEffect, useState } from "react";

interface SettingsScreenProps {
  onToast: (message: string) => void;
  onMembersChanged?: () => void;
}

export function SettingsScreen({
  onToast,
  onMembersChanged,
}: SettingsScreenProps) {
  const [org, setOrg] = useState<OrganizationInfo | null>(null);
  const [orgName, setOrgName] = useState("");
  const [timezone, setTimezone] = useState("Asia/Ho_Chi_Minh");
  const [members, setMembers] = useState<OrgMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingOrg, setSavingOrg] = useState(false);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteName, setInviteName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<OrganizationRole>("MEMBER");
  const [inviting, setInviting] = useState(false);
  /** Shown until dismissed: the admin must pass this password on. */
  const [newAccount, setNewAccount] = useState<{ email: string; password: string } | null>(null);


  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [orgRes, membersRes] = await Promise.all([
        fetchCurrentOrganization(),
        fetchMembers(),
      ]);
      setOrg(orgRes.data);
      setOrgName(orgRes.data.name);
      setTimezone(orgRes.data.timezone || "Asia/Ho_Chi_Minh");
      setMembers(membersRes.data);
    } catch (error) {
      onToast(
        error instanceof ApiError
          ? error.message
          : "Không tải được cài đặt team",
      );
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveOrg() {
    if (!orgName.trim() || savingOrg) return;
    setSavingOrg(true);
    try {
      const { data } = await updateCurrentOrganization({
        name: orgName.trim(),
        timezone,
      });
      setOrg((current) => (current ? { ...current, ...data } : data));
      onToast("Đã lưu thông tin team");
    } catch (error) {
      onToast(
        error instanceof ApiError ? error.message : "Không lưu được thông tin team",
      );
    } finally {
      setSavingOrg(false);
    }
  }

  async function handleInvite() {
    if (!inviteName.trim() || !inviteEmail.trim() || inviting) return;
    setInviting(true);
    try {
      const { data } = await inviteMember({
        name: inviteName.trim(),
        email: inviteEmail.trim(),
        role: inviteRole,
      });
      setMembers((current) => {
        const without = current.filter((m) => m.id !== data.id);
        return [...without, data];
      });
      setInviteOpen(false);
      setInviteName("");
      setInviteEmail("");
      setInviteRole("MEMBER");
      onMembersChanged?.();
      if (data.temporaryPassword) {
        setNewAccount({ email: data.email, password: data.temporaryPassword });
      } else {
        onToast(`Đã thêm ${data.name} vào team`);
      }
    } catch (error) {
      onToast(
        error instanceof ApiError ? error.message : "Không mời được thành viên",
      );
    } finally {
      setInviting(false);
    }
  }

  async function handleUpdateMember(
    userId: string,
    body: { role?: OrganizationRole; status?: MembershipStatusApi },
  ) {
    try {
      const { data } = await updateMember(userId, body);
      setMembers((current) =>
        current.map((m) => (m.id === userId ? { ...m, ...data } : m)),
      );
      onMembersChanged?.();
      onToast("Đã cập nhật thành viên");
    } catch (error) {
      onToast(
        error instanceof ApiError
          ? error.message
          : "Không cập nhật được thành viên",
      );
    }
  }

  const canManage =
    org?.role === "ADMIN" || org?.role === "MANAGER";
  const isAdmin = org?.role === "ADMIN";

  return (
    <div className="screen-stack">
      <PageHeading
        title="Cài đặt"
        subtitle={
          org
            ? `${org.name} · Vai trò: ${org.role ?? "—"}`
            : "Team và thành viên"
        }
      >
        <button
          type="button"
          className="button button-secondary"
          onClick={() => void load()}
        >
          Tải lại
        </button>
      </PageHeading>

      {loading ? <p className="toolbar-hint">Đang tải…</p> : null}

      {newAccount ? (
        <div className="inline-banner success" role="status">
          <span>
            Đã tạo tài khoản <strong>{newAccount.email}</strong> với mật khẩu tạm{" "}
            <code>{newAccount.password}</code>. Hãy gửi cho người này — mật khẩu sẽ không hiện lại.
          </span>
          <button
            type="button"
            className="button button-secondary button-sm"
            onClick={() => {
              void navigator.clipboard?.writeText(newAccount.password);
              onToast("Đã chép mật khẩu tạm");
            }}
          >
            Chép mật khẩu
          </button>
          <button type="button" className="button button-ghost button-sm" onClick={() => setNewAccount(null)}>
            Đóng
          </button>
        </div>
      ) : null}

      <div className="settings-grid">
        <section className="panel">
          <header className="section-header panel-header">
            <div className="section-title">
              <Icon name="building" size={17} />
              <h2>Thông tin team</h2>
            </div>
          </header>
          <div className="settings-form">
            <label>
              Tên team
              <input
                value={orgName}
                disabled={!isAdmin}
                onChange={(event) => setOrgName(event.target.value)}
              />
            </label>
            <label>
              Múi giờ mặc định
              <select
                value={timezone}
                disabled={!isAdmin}
                onChange={(event) => setTimezone(event.target.value)}
              >
                <option value="Asia/Ho_Chi_Minh">
                  Asia/Ho_Chi_Minh (UTC+7)
                </option>
                <option value="Asia/Bangkok">Asia/Bangkok (UTC+7)</option>
                <option value="UTC">UTC</option>
              </select>
            </label>
            {isAdmin ? (
              <button
                type="button"
                className="button button-primary"
                disabled={savingOrg}
                onClick={() => void saveOrg()}
              >
                {savingOrg ? "Đang lưu…" : "Lưu thay đổi"}
              </button>
            ) : (
              <p className="field-hint">Chỉ Admin được sửa thông tin team.</p>
            )}
          </div>
        </section>

        <section className="panel settings-wide">
          <header className="section-header panel-header">
            <div className="section-title">
              <h2>Thành viên</h2>
            </div>
            {canManage ? (
              <button
                type="button"
                className="button button-primary button-sm"
                onClick={() => setInviteOpen(true)}
              >
                <Icon name="plus" size={14} /> Mời thành viên
              </button>
            ) : null}
          </header>
          <div className="members-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Thành viên</th>
                  <th>Email</th>
                  <th>Vai trò</th>
                  <th>Trạng thái</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {members.map((member) => {
                  const person = personFromUser(member);
                  const status = member.status ?? "ACTIVE";
                  return (
                    <tr key={member.id}>
                      <td>
                        <span className="member-cell">
                          <Avatar person={person} size="sm" />
                          {member.name}
                        </span>
                      </td>
                      <td>{member.email}</td>
                      <td>
                        {isAdmin ? (
                          <select
                            className="inline-select"
                            value={member.role}
                            onChange={(event) =>
                              void handleUpdateMember(member.id, {
                                role: event.target
                                  .value as OrganizationRole,
                              })
                            }
                          >
                            <option value="ADMIN">Admin</option>
                            <option value="MANAGER">Manager</option>
                            <option value="MEMBER">Member</option>
                          </select>
                        ) : (
                          member.role
                        )}
                      </td>
                      <td>
                        <StatusBadge
                          tone={
                            status === "ACTIVE"
                              ? "green"
                              : status === "SUSPENDED"
                                ? "red"
                                : "amber"
                          }
                        >
                          {status}
                        </StatusBadge>
                      </td>
                      <td>
                        {isAdmin && status === "ACTIVE" ? (
                          <button
                            type="button"
                            className="text-button"
                            onClick={() =>
                              void handleUpdateMember(member.id, {
                                status: "SUSPENDED",
                              })
                            }
                          >
                            Khóa
                          </button>
                        ) : null}
                        {isAdmin && status === "SUSPENDED" ? (
                          <button
                            type="button"
                            className="text-button"
                            onClick={() =>
                              void handleUpdateMember(member.id, {
                                status: "ACTIVE",
                              })
                            }
                          >
                            Mở khóa
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {isAdmin ? <ApiKeysPanel onToast={onToast} /> : null}
      </div>

      {inviteOpen ? (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setInviteOpen(false);
          }}
        >
          <section className="task-modal" role="dialog" aria-modal="true">
            <header>
              <div>
                <span className="eyebrow">Thành viên</span>
                <h2>Mời vào team</h2>
              </div>
              <button
                type="button"
                className="modal-close"
                onClick={() => setInviteOpen(false)}
              >
                ×
              </button>
            </header>
            <div className="modal-body">
              <label className="field">
                <span>Họ tên</span>
                <input
                  value={inviteName}
                  onChange={(event) => setInviteName(event.target.value)}
                />
              </label>
              <label className="field">
                <span>Email</span>
                <input
                  type="email"
                  value={inviteEmail}
                  onChange={(event) => setInviteEmail(event.target.value)}
                />
              </label>
              <label className="field">
                <span>Vai trò</span>
                <select
                  value={inviteRole}
                  onChange={(event) =>
                    setInviteRole(event.target.value as OrganizationRole)
                  }
                >
                  {isAdmin ? <option value="ADMIN">Admin</option> : null}
                  <option value="MANAGER">Manager</option>
                  <option value="MEMBER">Member</option>
                </select>
              </label>
            </div>
            <footer>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setInviteOpen(false)}
              >
                Hủy
              </button>
              <button
                type="button"
                className="button button-primary"
                disabled={inviting}
                onClick={() => void handleInvite()}
              >
                {inviting ? "Đang mời…" : "Mời thành viên"}
              </button>
            </footer>
          </section>
        </div>
      ) : null}

    </div>
  );
}
