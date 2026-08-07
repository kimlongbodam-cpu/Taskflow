"use client";

import {
  fetchAiCenter,
  type AiCenterLog,
  type AiCenterOverview,
} from "@/platform/api/ai-api";
import { formatApiError, logApiError } from "@/platform/api/format-api-error";
import { Icon } from "@/shared/components/icon";
import { PageHeading, StatusBadge } from "@/shared/components/ui";
import { useCallback, useEffect, useState } from "react";

const POLICY_STORAGE_KEY = "teamflow.ai.policy.v1";

type PolicyState = {
  personalizeReminder: boolean;
  ruleFallback: boolean;
  readAiCommands: boolean;
  requireDraftApproval: boolean;
};

function loadPolicy(defaults: PolicyState): PolicyState {
  if (typeof window === "undefined") return defaults;
  try {
    const raw = localStorage.getItem(POLICY_STORAGE_KEY);
    if (!raw) return defaults;
    return { ...defaults, ...JSON.parse(raw) };
  } catch {
    return defaults;
  }
}

function savePolicy(policy: PolicyState) {
  try {
    localStorage.setItem(POLICY_STORAGE_KEY, JSON.stringify(policy));
  } catch {
    /* ignore */
  }
}

export function AiCenterScreen({
  onToast,
}: {
  onToast: (message: string) => void;
}) {
  const [data, setData] = useState<AiCenterOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [policy, setPolicy] = useState<PolicyState>({
    personalizeReminder: true,
    ruleFallback: true,
    readAiCommands: true,
    requireDraftApproval: true,
  });
  const [capEnabled, setCapEnabled] = useState({
    deadlineWatch: true,
    reminders: true,
    chatTaskDraft: true,
    reportDraft: true,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data: overview } = await fetchAiCenter();
      setData(overview);
      setPolicy((prev) =>
        loadPolicy({
          ...prev,
          ...overview.policy,
          // locked approval always true
          requireDraftApproval: true,
        }),
      );
    } catch (error) {
      logApiError(error, "ai.center");
      onToast(formatApiError(error, "Không tải được AI Center"));
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  function updatePolicy(key: keyof PolicyState, value: boolean) {
    if (key === "requireDraftApproval") {
      onToast("Phê duyệt draft luôn bắt buộc — không tắt được");
      return;
    }
    setPolicy((current) => {
      const next = { ...current, [key]: value };
      savePolicy(next);
      return next;
    });
    onToast(`${value ? "Đã bật" : "Đã tắt"} policy (lưu trên trình duyệt)`);
  }

  const caps = data?.capabilities;

  const capabilityCards = [
    {
      key: "deadlineWatch" as const,
      initials: "TD",
      title: "Theo dõi deadline",
      copy: "Phát hiện task sắp hạn, quá hạn hoặc đang mở có hạn.",
      stat: caps
        ? `${caps.deadlineWatch.watching} đang theo dõi · ${caps.deadlineWatch.overdue} quá hạn · ${caps.deadlineWatch.dueSoon} ≤48h`
        : loading
          ? "Đang tải…"
          : "—",
    },
    {
      key: "reminders" as const,
      initials: "CN",
      title: "Reminder (rule)",
      copy: "Lời nhắc −24h / −1h / quá hạn qua in-app; worker chạy nền.",
      stat: caps
        ? `${caps.reminders.scheduled} xếp lịch · ${caps.reminders.sentThisWeek} gửi / 7 ngày · ${caps.reminders.failed} lỗi`
        : "—",
    },
    {
      key: "chatTaskDraft" as const,
      initials: "TK",
      title: "AI Task từ chat",
      copy: "Lệnh @AI tạo task nháp; task thật sau khi duyệt.",
      stat: caps
        ? `${caps.chatTaskDraft.createdThisWeek} task nguồn AI_CHAT / 7 ngày`
        : "—",
    },
    {
      key: "reportDraft" as const,
      initials: "BC",
      title: "AI Báo cáo",
      copy: "Soạn báo cáo nháp từ số liệu thật; Manager duyệt.",
      stat: caps
        ? `${caps.reportDraft.createdThisWeek} nháp / 7 ngày`
        : "—",
    },
  ];

  return (
    <div className="screen-stack">
      <PageHeading
        title="AI & nhắc việc"
        subtitle={
          data
            ? `Dữ liệu thật · cập nhật ${new Date(data.generatedAt).toLocaleString("vi-VN")}`
            : "Quản lý capability, reminder policy và audit log"
        }
      >
        <button
          type="button"
          className="button button-secondary"
          onClick={() => void load()}
        >
          <Icon name="clock" size={14} /> Làm mới
        </button>
      </PageHeading>

      <div className="capability-grid">
        {capabilityCards.map((capability) => (
          <CapabilityCard
            key={capability.key}
            initials={capability.initials}
            title={capability.title}
            copy={capability.copy}
            stat={capability.stat}
            on={capEnabled[capability.key]}
            onToggle={() => {
              setCapEnabled((c) => {
                const next = { ...c, [capability.key]: !c[capability.key] };
                onToast(
                  `${next[capability.key] ? "Đã bật" : "Đã tắt"} ${capability.title} (UI preference)`,
                );
                return next;
              });
            }}
          />
        ))}
      </div>

      <div className="dashboard-grid ai-lower-grid">
        <section className="panel">
          <header className="section-header panel-header">
            <div className="section-title">
              <h2>Nhật ký AI & reminder</h2>
            </div>
            <StatusBadge tone="gray">
              {data?.logs.length ?? 0} mục · API
            </StatusBadge>
          </header>
          <div className="log-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Hành động</th>
                  <th>Kênh</th>
                  <th>Thời gian</th>
                  <th>Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={4}>
                      <p className="field-hint">Đang tải nhật ký…</p>
                    </td>
                  </tr>
                ) : !data?.logs.length ? (
                  <tr>
                    <td colSpan={4}>
                      <p className="field-hint">
                        Chưa có reminder/audit. Tạo task có deadline hoặc soạn
                        báo cáo AI để sinh log.
                      </p>
                    </td>
                  </tr>
                ) : (
                  data.logs.map((log) => (
                    <LogRow key={`${log.kind}-${log.id}`} log={log} />
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel">
          <header className="section-header panel-header">
            <div className="section-title">
              <h2>Policy & quyền AI</h2>
            </div>
          </header>
          <div className="policy-list">
            <PolicyRow
              title="Cá nhân hóa lời nhắc"
              copy="AI chỉ điều chỉnh trong policy tổ chức (UI flag)"
              on={policy.personalizeReminder}
              onToggle={() =>
                updatePolicy("personalizeReminder", !policy.personalizeReminder)
              }
            />
            <PolicyRow
              title="Rule fallback"
              copy="Reminder rule luôn chạy khi LLM tắt — worker nền đã bật"
              on={policy.ruleFallback}
              onToggle={() =>
                updatePolicy("ruleFallback", !policy.ruleFallback)
              }
            />
            <PolicyRow
              title="Đọc lệnh @AI trong chat"
              copy="Chỉ tin gọi @AI; tạo task nháp chờ duyệt"
              on={policy.readAiCommands}
              onToggle={() =>
                updatePolicy("readAiCommands", !policy.readAiCommands)
              }
            />
            <PolicyRow
              title="Phê duyệt task/report draft"
              copy="Luôn cần người có quyền duyệt"
              on={policy.requireDraftApproval}
              locked
              onToggle={() =>
                updatePolicy(
                  "requireDraftApproval",
                  !policy.requireDraftApproval,
                )
              }
            />
          </div>
        </section>
      </div>
    </div>
  );
}

function LogRow({ log }: { log: AiCenterLog }) {
  const time = new Date(log.time);
  return (
    <tr>
      <td>{log.action}</td>
      <td>{log.channel}</td>
      <td>
        {Number.isNaN(time.getTime())
          ? log.time
          : time.toLocaleString("vi-VN")}
      </td>
      <td>
        <StatusBadge
          tone={
            log.status === "sent"
              ? "green"
              : log.status === "failed"
                ? "red"
                : log.status === "pending"
                  ? "amber"
                  : "gray"
          }
        >
          {log.status === "sent"
            ? "Đã gửi"
            : log.status === "failed"
              ? "Thất bại"
              : log.status === "pending"
                ? "Chờ / xử lý"
                : "Đã xếp lịch"}
        </StatusBadge>
      </td>
    </tr>
  );
}

function CapabilityCard({
  initials,
  title,
  copy,
  stat,
  on,
  onToggle,
}: {
  initials: string;
  title: string;
  copy: string;
  stat: string;
  on: boolean;
  onToggle: () => void;
}) {
  return (
    <article className="capability-card">
      <header>
        <span className="capability-avatar">{initials}</span>
        <span>
          <strong>{title}</strong>
          <StatusBadge tone={on ? "green" : "gray"}>
            {on ? "Đang bật" : "Đã tắt"}
          </StatusBadge>
        </span>
      </header>
      <p>{copy}</p>
      <footer>
        <small>{stat}</small>
        <button
          type="button"
          className={`toggle${on ? " on" : ""}`}
          aria-label={`${on ? "Tắt" : "Bật"} ${title}`}
          onClick={onToggle}
        >
          <span />
        </button>
      </footer>
    </article>
  );
}

function PolicyRow({
  title,
  copy,
  on,
  locked = false,
  onToggle,
}: {
  title: string;
  copy: string;
  on: boolean;
  locked?: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="policy-row">
      <span>
        <strong>{title}</strong>
        <small>{copy}</small>
      </span>
      <button
        type="button"
        className={`toggle${on ? " on" : ""}`}
        disabled={locked}
        onClick={onToggle}
        aria-label={`${on ? "Tắt" : "Bật"} ${title}`}
      >
        <span />
      </button>
    </div>
  );
}
