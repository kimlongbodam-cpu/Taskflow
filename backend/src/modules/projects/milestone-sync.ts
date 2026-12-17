import { Prisma, PrismaClient, TaskStatus } from "@prisma/client";

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Keeps milestone completion in step with its tasks:
 * - every linked (non-deleted) task DONE → milestone marked done
 * - any linked task not DONE → milestone reopened
 * Milestones without linked tasks are left alone (manual toggle still applies).
 * Returns ids whose completion state changed.
 */
export async function syncMilestoneCompletion(
  db: Db,
  organizationId: string,
  milestoneIds: Array<string | null | undefined>,
): Promise<string[]> {
  const ids = [...new Set(milestoneIds.filter((id): id is string => Boolean(id)))];
  if (ids.length === 0) return [];

  const milestones = await db.milestone.findMany({
    where: { organizationId, id: { in: ids } },
    select: {
      id: true,
      doneAt: true,
      tasks: { where: { deletedAt: null }, select: { status: true } },
    },
  });

  const changed: string[] = [];
  for (const milestone of milestones) {
    if (milestone.tasks.length === 0) continue;
    const allDone = milestone.tasks.every(
      (task) => task.status === TaskStatus.DONE,
    );
    if (allDone && !milestone.doneAt) {
      await db.milestone.update({
        where: { id: milestone.id },
        data: { doneAt: new Date() },
      });
      changed.push(milestone.id);
    } else if (!allDone && milestone.doneAt) {
      await db.milestone.update({
        where: { id: milestone.id },
        data: { doneAt: null },
      });
      changed.push(milestone.id);
    }
  }
  return changed;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000; // Asia/Ho_Chi_Minh, no DST

/** UTC ms of the local (UTC+7) Monday that starts the week containing `date`. */
export function weekStartOf(date: Date): number {
  const local = new Date(date.getTime() + VN_OFFSET_MS);
  const weekday = (local.getUTCDay() + 6) % 7; // Monday = 0
  return Date.UTC(
    local.getUTCFullYear(),
    local.getUTCMonth(),
    local.getUTCDate() - weekday,
  );
}

/** "Tuần 21/12 – 27/12" for the week starting at `monday`. */
export function weekTitle(monday: number): string {
  const dayMonth = (ms: number) => {
    const d = new Date(ms);
    return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  };
  return `Tuần ${dayMonth(monday)} – ${dayMonth(monday + 6 * DAY_MS)}`;
}

/** Re-number milestone positions of a project by due date. */
export async function reorderMilestones(
  db: Db,
  organizationId: string,
  projectId: string,
) {
  const ordered = await db.milestone.findMany({
    where: { organizationId, projectId },
    orderBy: [{ dueAt: "asc" }, { position: "asc" }],
    select: { id: true, position: true },
  });
  for (const [position, item] of ordered.entries()) {
    if (item.position !== position) {
      await db.milestone.update({ where: { id: item.id }, data: { position } });
    }
  }
}

/**
 * Picks the milestone a new task should belong to:
 * the earliest unfinished milestone due on/after the task, otherwise the
 * task's week milestone ("Tuần …"), created when missing.
 */
export async function resolveAutoMilestone(
  db: Db,
  organizationId: string,
  projectId: string,
  dueAt: Date,
): Promise<string> {
  const covering = await db.milestone.findFirst({
    where: { organizationId, projectId, doneAt: null, dueAt: { gte: dueAt } },
    orderBy: [{ dueAt: "asc" }, { position: "asc" }],
    select: { id: true },
  });
  if (covering) return covering.id;

  const title = weekTitle(weekStartOf(dueAt));
  const existing = await db.milestone.findFirst({
    where: { organizationId, projectId, title },
  });
  if (existing) {
    if (existing.dueAt.getTime() < dueAt.getTime()) {
      await db.milestone.update({ where: { id: existing.id }, data: { dueAt } });
      await reorderMilestones(db, organizationId, projectId);
    }
    return existing.id;
  }
  const created = await db.milestone.create({
    data: { organizationId, projectId, title, dueAt },
  });
  await reorderMilestones(db, organizationId, projectId);
  return created.id;
}

const WEEK_TITLE = /^Tuần \d{2}\/\d{2} – \d{2}\/\d{2}$/;

/**
 * Deletes an auto-generated week milestone ("Tuần …") once no task uses it,
 * so moving deadlines around does not leave empty weekly milestones behind.
 * Named (hand-made) milestones are never touched.
 */
export async function removeEmptyWeekMilestone(
  db: Db,
  organizationId: string,
  milestoneId: string,
) {
  const milestone = await db.milestone.findFirst({
    where: { id: milestoneId, organizationId },
    select: { id: true, title: true, projectId: true, _count: { select: { tasks: true } } },
  });
  if (!milestone || !WEEK_TITLE.test(milestone.title)) return;
  if (milestone._count.tasks > 0) return;
  await db.milestone.delete({ where: { id: milestone.id } });
  await reorderMilestones(db, organizationId, milestone.projectId);
}
