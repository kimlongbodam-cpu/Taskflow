"use client";

import { ApiError } from "@/platform/api/api-client";
import {
  createDepartment,
  deleteDepartment,
  fetchCurrentOrganization,
  fetchDepartments,
  fetchMembers,
  inviteMember,
  updateCurrentOrganization,
  updateDepartment,
  updateMember,
} from "@/platform/api/org-api";
import { personFromUser } from "@/platform/tasks/map-task";
import type {
  Department,
  MembershipStatusApi,
  OrganizationInfo,
  OrganizationRole,
  OrgMember,
} from "@/platform/types";
import { Icon } from "@/shared/components/icon";
import { Avatar, PageHeading, StatusBadge } from "@/shared/components/ui";
import { useCallback, useEffect, useMemo, useState } from "react";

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
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingOrg, setSavingOrg] = useState(false);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteName, setInviteName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<OrganizationRole>("MEMBER");
  const [inviting, setInviting] = useState(false);

  const [deptOpen, setDeptOpen] = useState(false);
  const [deptName, setDeptName] = useState("");
  const [deptManagerId, setDeptManagerId] = useState("");
  const [savingDept, setSavingDept] = useState(false);

  const activeMembers = useMemo(
    () => members.filter((m) => (m.status ?? "ACTIVE") === "ACTIVE"),
    [members],
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [orgRes, membersRes, deptRes] = await Promise.all([
        fetchCurrentOrganization(),
        fetchMembers(),
        fetchDepartments(),
      ]);
      setOrg(orgRes.data);
      setOrgName(orgRes.data.name);
      setTimezone(orgRes.data.timezone || "Asia/Ho_Chi_Minh");
      setMembers(membersRes.data);
      setDepartments(deptRes.data);
    } catch (error) {
      onToast(
        error instanceof ApiError
          ? error.message
          : "Không tải được cài đặt tổ chức",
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
      onToast("Đã lưu thông tin tổ chức");
    } catch (error) {
      onToast(
        error instanceof ApiError ? error.message : "Không lưu được tổ chức",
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
        onToast(
          `Đã mời ${data.email}. Mật khẩu tạm: ${data.temporaryPassword}`,
        );
      } else {
        onToast(`Đã thêm ${data.name} vào tổ chức`);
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

  async function handleCreateDepartment() {
    if (!deptName.trim() || savingDept) return;
    setSavingDept(true);
    try {
      const { data } = await createDepartment({
        name: deptName.trim(),
        managerId: deptManagerId || undefined,
      });
      setDepartments((current) =>
        [...current, data].sort((a, b) => a.name.localeCompare(b.name, "vi")),
      );
      setDeptOpen(false);
      setDeptName("");
      setDeptManagerId("");
      onToast(`Đã tạo phòng ban “${data.name}”`);
    } catch (error) {
      onToast(
        error instanceof ApiError
          ? error.message
          : "Không tạo được phòng ban",
      );
    } finally {
      setSavingDept(false);
    }
  }

  async function handleDeleteDepartment(dept: Department) {
    const ok = window.confirm(`Xóa phòng ban “${dept.name}”?`);
    if (!ok) return;
    try {
      await deleteDepartment(dept.id);
      setDepartments((current) => current.filter((d) => d.id !== dept.id));
      onToast("Đã xóa phòng ban");
    } catch (error) {
      onToast(
        error instanceof ApiError
          ? error.message
          : "Không xóa được phòng ban",
      );
    }
  }

  async function handleChangeManager(deptId: string, managerId: string) {
    try {
      const { data } = await updateDepartment(deptId, {
        managerId: managerId || null,
      });
      setDepartments((current) =>
        current.map((d) => (d.id === deptId ? data : d)),
      );
      onToast("Đã cập nhật quản lý phòng ban");
    } catch (error) {
      onToast(
        error instanceof ApiError
          ? error.message
          : "Không cập nhật được phòng ban",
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
            : "Tổ chức, thành viên, phòng ban"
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

      <div className="settings-grid">
        <section className="panel">
          <header className="section-header panel-header">
            <div className="section-title">
              <Icon name="building" size={17} />
              <h2>Thông tin tổ chức</h2>
            </div>
          </header>
          <div className="settings-form">
            <label>
              Tên tổ chức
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
              <p className="field-hint">Chỉ Admin được sửa thông tin tổ chức.</p>
            )}
          </div>
        </section>

        <section className="panel">
          <header className="section-header panel-header">
            <div className="section-title">
              <h2>Phòng ban</h2>
            </div>
            {canManage ? (
              <button
                type="button"
                className="button button-secondary button-sm"
                onClick={() => setDeptOpen(true)}
              >
                <Icon name="plus" size={14} /> Thêm
              </button>
            ) : null}
          </header>
          <div className="department-list">
            {departments.length === 0 ? (
              <p className="field-hint">Chưa có phòng ban.</p>
            ) : (
              departments.map((dept) => {
                const manager = dept.manager
                  ? personFromUser(dept.manager)
                  : null;
                return (
                  <article key={dept.id} className="department-row">
                    {manager ? (
                      <Avatar person={manager} size="sm" />
                    ) : (
                      <span className="dept-placeholder">PB</span>
                    )}
                    <span className="department-copy">
                      <strong>{dept.name}</strong>
                      <small>
                        {dept.projectCount ?? 0} dự án · Quản lý:{" "}
                        {dept.manager?.name ?? "Chưa gán"}
                      </small>
                      {canManage ? (
                        <select
                          className="inline-select"
                          value={dept.managerId ?? ""}
                          onChange={(event) =>
                            void handleChangeManager(
                              dept.id,
                              event.target.value,
                            )
                          }
                        >
                          <option value="">— Chọn quản lý —</option>
                          {activeMembers.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name}
                            </option>
                          ))}
                        </select>
                      ) : null}
                    </span>
                    {isAdmin ? (
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => void handleDeleteDepartment(dept)}
                      >
                        Xóa
                      </button>
                    ) : null}
                  </article>
                );
              })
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
                <h2>Mời vào tổ chức</h2>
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

      {deptOpen ? (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDeptOpen(false);
          }}
        >
          <section className="task-modal" role="dialog" aria-modal="true">
            <header>
              <div>
                <span className="eyebrow">Phòng ban</span>
                <h2>Tạo phòng ban</h2>
              </div>
              <button
                type="button"
                className="modal-close"
                onClick={() => setDeptOpen(false)}
              >
                ×
              </button>
            </header>
            <div className="modal-body">
              <label className="field">
                <span>Tên phòng ban</span>
                <input
                  value={deptName}
                  onChange={(event) => setDeptName(event.target.value)}
                  placeholder="Ví dụ: Marketing"
                />
              </label>
              <label className="field">
                <span>Quản lý</span>
                <select
                  value={deptManagerId}
                  onChange={(event) => setDeptManagerId(event.target.value)}
                >
                  <option value="">— Không gán —</option>
                  {activeMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <footer>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setDeptOpen(false)}
              >
                Hủy
              </button>
              <button
                type="button"
                className="button button-primary"
                disabled={savingDept}
                onClick={() => void handleCreateDepartment()}
              >
                {savingDept ? "Đang tạo…" : "Tạo phòng ban"}
              </button>
            </footer>
          </section>
        </div>
      ) : null}
    </div>
  );
}
