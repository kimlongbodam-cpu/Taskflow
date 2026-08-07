import { Injectable, NotFoundException } from "@nestjs/common";
import {
  ActorType,
  MembershipStatus,
  TaskStatus,
} from "@prisma/client";
import { randomUUID } from "node:crypto";
import { PrismaService } from "@/platform/database/prisma.service";

const COLORS = [
  "#4f46e5",
  "#0ea5e9",
  "#10b981",
  "#f59e0b",
  "#ef4444",
  "#8b5cf6",
  "#ec4899",
];

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async getSummary(organizationId: string) {
    const now = new Date();
    const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    const [tasks, projects, departments, members] = await Promise.all([
      this.prisma.task.findMany({
        where: { organizationId, deletedAt: null },
        include: {
          department: { select: { id: true, name: true } },
          project: { select: { id: true, name: true } },
          assignees: {
            include: {
              user: { select: { id: true, name: true } },
            },
          },
        },
      }),
      this.prisma.project.findMany({
        where: { organizationId, deletedAt: null },
        select: {
          id: true,
          name: true,
          health: true,
          progress: true,
          status: true,
          dueAt: true,
          startAt: true,
          department: { select: { id: true, name: true } },
          owner: { select: { id: true, name: true } },
          milestones: {
            select: {
              id: true,
              title: true,
              dueAt: true,
              doneAt: true,
              position: true,
            },
            orderBy: { position: "asc" },
          },
        },
      }),
      this.prisma.department.findMany({
        where: { organizationId },
        select: { id: true, name: true },
      }),
      this.prisma.organizationMember.findMany({
        where: { organizationId, status: MembershipStatus.ACTIVE },
        include: {
          user: { select: { id: true, name: true } },
        },
      }),
    ]);

    const total = tasks.length;
    const done = tasks.filter((t) => t.status === TaskStatus.DONE).length;
    const open = total - done;
    const overdue = tasks.filter(
      (t) =>
        t.status !== TaskStatus.DONE &&
        t.dueAt &&
        t.dueAt.getTime() < now.getTime(),
    ).length;

    const doneWithDue = tasks.filter(
      (t) => t.status === TaskStatus.DONE && t.dueAt,
    );
    const onTimeDone = doneWithDue.filter(
      (t) => t.updatedAt.getTime() <= (t.dueAt?.getTime() ?? 0),
    ).length;
    const onTimeRate =
      doneWithDue.length > 0
        ? Math.round((onTimeDone / doneWithDue.length) * 100)
        : done > 0
          ? 100
          : 0;

    const doneThisWeek = tasks.filter(
      (t) =>
        t.status === TaskStatus.DONE &&
        t.updatedAt >= weekAgo,
    ).length;

    // On-time rate by department (among done tasks with due, or open/done mix)
    const deptMap = new Map<
      string,
      { name: string; total: number; done: number; onTime: number; withDue: number }
    >();
    for (const d of departments) {
      deptMap.set(d.id, {
        name: d.name,
        total: 0,
        done: 0,
        onTime: 0,
        withDue: 0,
      });
    }
    deptMap.set("__none__", {
      name: "Chưa gán phòng",
      total: 0,
      done: 0,
      onTime: 0,
      withDue: 0,
    });

    for (const t of tasks) {
      const key = t.departmentId ?? "__none__";
      const row = deptMap.get(key) ?? {
        name: t.department?.name ?? "Chưa gán phòng",
        total: 0,
        done: 0,
        onTime: 0,
        withDue: 0,
      };
      row.total += 1;
      if (t.status === TaskStatus.DONE) {
        row.done += 1;
        if (t.dueAt) {
          row.withDue += 1;
          if (t.updatedAt.getTime() <= t.dueAt.getTime()) row.onTime += 1;
        }
      }
      deptMap.set(key, row);
    }

    const byDepartment = Array.from(deptMap.values())
      .filter((d) => d.total > 0)
      .map((d, i) => {
        const rate =
          d.withDue > 0
            ? Math.round((d.onTime / d.withDue) * 100)
            : d.done > 0
              ? Math.round((d.done / d.total) * 100)
              : 0;
        return {
          name: d.name,
          value: rate,
          total: d.total,
          done: d.done,
          color: COLORS[i % COLORS.length],
        };
      })
      .sort((a, b) => b.value - a.value);

    // Workload = open tasks per assignee
    const loadMap = new Map<string, { name: string; open: number; total: number }>();
    for (const m of members) {
      loadMap.set(m.user.id, { name: m.user.name, open: 0, total: 0 });
    }
    for (const t of tasks) {
      for (const a of t.assignees) {
        const row = loadMap.get(a.userId) ?? {
          name: a.user.name,
          open: 0,
          total: 0,
        };
        row.total += 1;
        if (t.status !== TaskStatus.DONE) row.open += 1;
        loadMap.set(a.userId, row);
      }
    }

    const maxOpen = Math.max(
      1,
      ...Array.from(loadMap.values()).map((x) => x.open),
    );
    const byAssignee = Array.from(loadMap.values())
      .filter((x) => x.total > 0 || x.open > 0)
      .map((x, i) => ({
        name: x.name,
        open: x.open,
        total: x.total,
        // bar width 0-100 relative to max open
        value: Math.round((x.open / maxOpen) * 100),
        color: COLORS[i % COLORS.length],
      }))
      .sort((a, b) => b.open - a.open);

    const riskTasks = tasks
      .filter(
        (t) =>
          t.status !== TaskStatus.DONE &&
          t.dueAt &&
          t.dueAt.getTime() < now.getTime() + 48 * 60 * 60 * 1000,
      )
      .slice(0, 8)
      .map((t) => ({
        id: t.id,
        title: t.title,
        dueAt: t.dueAt?.toISOString() ?? null,
        status: t.status,
        priority: t.priority,
        project: t.project?.name ?? null,
        assignees: t.assignees.map((a) => a.user.name),
        overdue: Boolean(t.dueAt && t.dueAt.getTime() < now.getTime()),
      }));

    // Per-project task breakdown (báo cáo dự án)
    const projectReports = projects.map((p, i) => {
      const pTasks = tasks.filter((t) => t.projectId === p.id);
      const pDone = pTasks.filter((t) => t.status === TaskStatus.DONE).length;
      const pOpen = pTasks.length - pDone;
      const pOverdue = pTasks.filter(
        (t) =>
          t.status !== TaskStatus.DONE &&
          t.dueAt &&
          t.dueAt.getTime() < now.getTime(),
      ).length;
      const pDoneWithDue = pTasks.filter(
        (t) => t.status === TaskStatus.DONE && t.dueAt,
      );
      const pOnTime = pDoneWithDue.filter(
        (t) => t.updatedAt.getTime() <= (t.dueAt?.getTime() ?? 0),
      ).length;
      const onTimeRateP =
        pDoneWithDue.length > 0
          ? Math.round((pOnTime / pDoneWithDue.length) * 100)
          : pDone > 0
            ? 100
            : 0;
      // Progress from tasks if any, else stored project.progress
      const computedProgress =
        pTasks.length > 0
          ? Math.round((pDone / pTasks.length) * 100)
          : p.progress;
      const msTotal = p.milestones.length;
      const msDone = p.milestones.filter((m) => m.doneAt).length;
      const msOverdue = p.milestones.filter(
        (m) => !m.doneAt && m.dueAt.getTime() < now.getTime(),
      ).length;
      const nextMilestone = p.milestones.find((m) => !m.doneAt) ?? null;

      return {
        id: p.id,
        name: p.name,
        health: p.health,
        status: p.status,
        progress: computedProgress,
        storedProgress: p.progress,
        departmentId: p.department?.id ?? null,
        department: p.department?.name ?? null,
        owner: p.owner?.name ?? null,
        dueAt: p.dueAt?.toISOString() ?? null,
        startAt: p.startAt?.toISOString() ?? null,
        tasks: {
          total: pTasks.length,
          open: pOpen,
          done: pDone,
          overdue: pOverdue,
          onTimeRate: onTimeRateP,
        },
        milestones: {
          total: msTotal,
          done: msDone,
          overdue: msOverdue,
          next: nextMilestone
            ? {
                id: nextMilestone.id,
                title: nextMilestone.title,
                dueAt: nextMilestone.dueAt.toISOString(),
              }
            : null,
        },
        color: COLORS[i % COLORS.length],
      };
    });

    // Sort: risk/late first, then by overdue tasks, then name
    const healthRank: Record<string, number> = {
      LATE: 0,
      RISK: 1,
      ON_TRACK: 2,
    };
    projectReports.sort((a, b) => {
      const hr =
        (healthRank[a.health] ?? 9) - (healthRank[b.health] ?? 9);
      if (hr !== 0) return hr;
      if (b.tasks.overdue !== a.tasks.overdue) {
        return b.tasks.overdue - a.tasks.overdue;
      }
      return a.name.localeCompare(b.name, "vi");
    });

    // Tiến độ theo phòng ban (dựa trên dự án thuộc phòng + task của các dự án đó)
    type DeptProgressAcc = {
      id: string;
      name: string;
      projectCount: number;
      activeProjects: number;
      riskProjects: number;
      progressSum: number;
      tasksTotal: number;
      tasksDone: number;
      tasksOpen: number;
      tasksOverdue: number;
      milestoneTotal: number;
      milestoneDone: number;
      projectNames: string[];
    };
    const deptProgressMap = new Map<string, DeptProgressAcc>();

    const ensureDept = (id: string, name: string): DeptProgressAcc => {
      let row = deptProgressMap.get(id);
      if (!row) {
        row = {
          id,
          name,
          projectCount: 0,
          activeProjects: 0,
          riskProjects: 0,
          progressSum: 0,
          tasksTotal: 0,
          tasksDone: 0,
          tasksOpen: 0,
          tasksOverdue: 0,
          milestoneTotal: 0,
          milestoneDone: 0,
          projectNames: [],
        };
        deptProgressMap.set(id, row);
      }
      return row;
    };

    for (const d of departments) {
      ensureDept(d.id, d.name);
    }

    for (const p of projectReports) {
      const key = p.departmentId ?? "__none__";
      const name = p.department ?? "Chưa gán phòng ban";
      const row = ensureDept(key, name);
      row.projectCount += 1;
      row.progressSum += p.progress;
      row.projectNames.push(p.name);
      if (p.status === "ACTIVE") row.activeProjects += 1;
      if (p.health === "RISK" || p.health === "LATE") row.riskProjects += 1;
      row.tasksTotal += p.tasks.total;
      row.tasksDone += p.tasks.done;
      row.tasksOpen += p.tasks.open;
      row.tasksOverdue += p.tasks.overdue;
      row.milestoneTotal += p.milestones.total;
      row.milestoneDone += p.milestones.done;
    }

    const progressByDepartment = Array.from(deptProgressMap.values())
      .filter((d) => d.projectCount > 0)
      .map((d, i) => {
        // Ưu tiên tiến độ theo task (done/total); fallback trung bình progress dự án
        const progressFromTasks =
          d.tasksTotal > 0
            ? Math.round((d.tasksDone / d.tasksTotal) * 100)
            : d.projectCount > 0
              ? Math.round(d.progressSum / d.projectCount)
              : 0;
        return {
          id: d.id,
          name: d.name,
          progress: progressFromTasks,
          avgProjectProgress:
            d.projectCount > 0
              ? Math.round(d.progressSum / d.projectCount)
              : 0,
          projectCount: d.projectCount,
          activeProjects: d.activeProjects,
          riskProjects: d.riskProjects,
          tasks: {
            total: d.tasksTotal,
            done: d.tasksDone,
            open: d.tasksOpen,
            overdue: d.tasksOverdue,
          },
          milestones: {
            total: d.milestoneTotal,
            done: d.milestoneDone,
          },
          projects: d.projectNames,
          color: COLORS[i % COLORS.length],
        };
      })
      .sort((a, b) => a.progress - b.progress); // thấp trước để dễ thấy phòng chậm

    const unassignedTasks = tasks.filter((t) => !t.projectId);
    const unassignedOpen = unassignedTasks.filter(
      (t) => t.status !== TaskStatus.DONE,
    ).length;

    return {
      period: {
        from: weekAgo.toISOString(),
        to: now.toISOString(),
        label: `7 ngày gần nhất · cập nhật ${now.toLocaleString("vi-VN")}`,
      },
      /** Phân biệt với Dashboard: dashboard = “hôm nay/7 ngày tới”, report = tổng hợp + dự án */
      scopeNote: {
        dashboard:
          "Tổng quan: việc hôm nay, sắp hạn 7 ngày, quá hạn — hành động nhanh trong ngày.",
        reports:
          "Báo cáo: tỷ lệ đúng hạn, workload, tiến độ từng dự án/milestone, nháp AI có duyệt.",
      },
      kpis: {
        totalTasks: total,
        openTasks: open,
        doneTasks: done,
        doneThisWeek,
        overdue,
        onTimeRate,
        projectCount: projects.length,
        activeProjects: projects.filter((p) => p.status === "ACTIVE").length,
        riskProjects: projects.filter(
          (p) => p.health === "RISK" || p.health === "LATE",
        ).length,
        unassignedOpenTasks: unassignedOpen,
      },
      byDepartment,
      byAssignee,
      riskTasks,
      /** @deprecated use projectReports */
      projects: projectReports.map((p) => ({
        id: p.id,
        name: p.name,
        health: p.health,
        progress: p.progress,
        department: p.department,
      })),
      projectReports,
      /** Tiến độ theo phòng ban (trong ngữ cảnh báo cáo dự án) */
      progressByDepartment,
    };
  }

  async generateDraft(organizationId: string, actorId: string) {
    const summary = await this.getSummary(organizationId);
    const id = randomUUID();
    const now = new Date();

    const topRisk = summary.riskTasks.filter((t) => t.overdue).slice(0, 3);
    const topLoad = summary.byAssignee.slice(0, 3);
    const topDept = summary.byDepartment[0];
    const projectReports = summary.projectReports ?? [];
    const riskProjects = projectReports.filter(
      (p) => p.health === "RISK" || p.health === "LATE" || p.tasks.overdue > 0,
    );

    const lines: string[] = [];
    lines.push(
      `Trong 7 ngày gần nhất, tổ chức có ${summary.kpis.totalTasks} task (${summary.kpis.doneTasks} hoàn thành, ${summary.kpis.openTasks} đang mở).`,
    );
    lines.push(
      `Tỷ lệ hoàn thành đúng hạn ước tính ${summary.kpis.onTimeRate}%. Tuần này hoàn thành ${summary.kpis.doneThisWeek} task; quá hạn hiện tại: ${summary.kpis.overdue}.`,
    );
    if (projectReports.length) {
      lines.push(
        `Dự án: ${projectReports.length} dự án — ${summary.kpis.activeProjects} active, ${summary.kpis.riskProjects} health rủi ro/trễ.`,
      );
      const highlight = riskProjects.slice(0, 3);
      if (highlight.length) {
        lines.push(
          `Báo cáo dự án cần chú ý: ${highlight
            .map(
              (p) =>
                `“${p.name}” (${p.progress}% · ${p.tasks.done}/${p.tasks.total} task · ${p.tasks.overdue} quá hạn · ${p.health})`,
            )
            .join("; ")}.`,
        );
      } else {
        const top = [...projectReports]
          .sort((a, b) => b.progress - a.progress)
          .slice(0, 2);
        lines.push(
          `Tiến độ dự án: ${top
            .map((p) => `“${p.name}” ${p.progress}% (${p.tasks.done}/${p.tasks.total})`)
            .join("; ")}.`,
        );
      }
    }
    if (topDept) {
      lines.push(
        `Phòng dẫn đầu tỷ lệ đúng hạn/tiến độ: ${topDept.name} (${topDept.value}%, ${topDept.done}/${topDept.total} task).`,
      );
    }
    if (topLoad.length) {
      lines.push(
        `Workload cao: ${topLoad
          .map((a) => `${a.name} (${a.open} task mở)`)
          .join(", ")}.`,
      );
    }
    if (topRisk.length) {
      lines.push(
        `Cần chú ý task quá hạn: ${topRisk.map((t) => `“${t.title}”`).join("; ")}.`,
      );
    } else if (summary.riskTasks.length) {
      lines.push(
        `Có ${summary.riskTasks.length} task sắp đến hạn trong 48 giờ — nên rà soát workload.`,
      );
    }
    lines.push(
      `Dự án: ${summary.kpis.activeProjects} đang active, ${summary.kpis.riskProjects} có health rủi ro/trễ (trên tổng ${summary.kpis.projectCount}).`,
    );

    const draft = {
      id,
      status: "pending" as const,
      title: `Báo cáo tuần · ${now.toLocaleDateString("vi-VN")}`,
      summary: lines.join(" "),
      bullets: lines,
      sources: {
        taskCount: summary.kpis.totalTasks,
        projectCount: summary.kpis.projectCount,
        generatedAt: now.toISOString(),
        model: "rule-based-v1",
      },
      snapshot: {
        kpis: summary.kpis,
        byDepartment: summary.byDepartment,
        byAssignee: summary.byAssignee,
        riskTaskIds: summary.riskTasks.map((t) => t.id),
      },
      createdAt: now.toISOString(),
    };

    await this.prisma.auditLog.create({
      data: {
        organizationId,
        actorType: ActorType.AI,
        actorId: null,
        actionType: "report.draft.created",
        entityType: "report_draft",
        entityId: id,
        payload: {
          requestedBy: actorId,
          draft,
        },
      },
    });

    return { draft, summary };
  }

  async decideDraft(
    organizationId: string,
    actorId: string,
    draftId: string,
    decision: "approved" | "rejected",
  ) {
    const created = await this.prisma.auditLog.findFirst({
      where: {
        organizationId,
        entityType: "report_draft",
        entityId: draftId,
        actionType: "report.draft.created",
      },
      orderBy: { createdAt: "desc" },
    });
    if (!created) {
      throw new NotFoundException({
        code: "REPORT_DRAFT_NOT_FOUND",
        message: "Không tìm thấy bản nháp báo cáo",
      });
    }

    await this.prisma.auditLog.create({
      data: {
        organizationId,
        actorType: ActorType.USER,
        actorId,
        actionType:
          decision === "approved"
            ? "report.draft.approved"
            : "report.draft.rejected",
        entityType: "report_draft",
        entityId: draftId,
        payload: {
          decision,
          decidedAt: new Date().toISOString(),
        },
      },
    });

    const payload = created.payload as { draft?: { title?: string } };
    return {
      id: draftId,
      status: decision,
      title: payload?.draft?.title ?? "Báo cáo tuần",
    };
  }

  async latestDraft(organizationId: string) {
    const row = await this.prisma.auditLog.findFirst({
      where: {
        organizationId,
        entityType: "report_draft",
        actionType: "report.draft.created",
      },
      orderBy: { createdAt: "desc" },
    });
    if (!row) return null;

    const decisions = await this.prisma.auditLog.findMany({
      where: {
        organizationId,
        entityType: "report_draft",
        entityId: row.entityId ?? undefined,
        actionType: {
          in: ["report.draft.approved", "report.draft.rejected"],
        },
      },
      orderBy: { createdAt: "desc" },
      take: 1,
    });

    const payload = row.payload as { draft?: Record<string, unknown> };
    const draft = payload?.draft ?? {};
    let status = "pending";
    if (decisions[0]?.actionType === "report.draft.approved") {
      status = "approved";
    } else if (decisions[0]?.actionType === "report.draft.rejected") {
      status = "rejected";
    }

    return {
      ...draft,
      id: row.entityId,
      status,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
