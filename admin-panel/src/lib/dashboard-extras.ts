import 'server-only';

import { prisma } from '@/lib/prisma';

export interface BackupSummary {
  readonly lastStartedAt: Date | null;
  readonly lastStatus: string | null;
  readonly nextRunAt: Date | null;
}

export interface ProductSummary {
  readonly tasks: number;
  readonly datasets: number;
  readonly testcases: number;
  readonly teams: number;
}

/**
 * The newest backup run and the next scheduled one.
 *
 * Why these columns and not a permission: `listRuns` demands `backup:schedule`, which an operator
 * who only watches the system does not hold, and schedule detail is not this summary's subject.
 */
export async function readBackupSummary(): Promise<BackupSummary> {
  const [lastRun, nextSchedule] = await Promise.all([
    prisma.backup_runs.findFirst({ orderBy: { startedAt: 'desc' }, select: { startedAt: true, status: true } }),
    prisma.backup_schedules.findFirst({
      where: { enabled: true },
      orderBy: { nextRunAt: 'asc' },
      select: { nextRunAt: true },
    }),
  ]);
  return {
    lastStartedAt: lastRun?.startedAt ?? null,
    lastStatus: lastRun?.status ?? null,
    nextRunAt: nextSchedule?.nextRunAt ?? null,
  };
}

/** Counts behind the product surfaces: four totals, asked in one round trip. */
export async function readProductSummary(): Promise<ProductSummary> {
  const [tasks, datasets, testcases, teams] = await Promise.all([
    prisma.tasks.count(),
    prisma.datasets.count(),
    prisma.testcases.count(),
    prisma.teams.count(),
  ]);
  return { tasks, datasets, testcases, teams };
}

export interface ContestSummary {
  readonly active: number;
  readonly closingToday: number;
  readonly nextStopAt: Date | null;
}

export interface AdminSummary {
  readonly admins: number;
  readonly groups: number;
}

/** Counts an administrator manages, beside the audit trail they already read. */
export async function readAdminSummary(): Promise<AdminSummary> {
  const [admins, groups] = await Promise.all([prisma.admins.count(), prisma.groups.count()]);
  return { admins, groups };
}

/**
 * Pending work: how many answers wait for a score, and how long the oldest has waited.
 *
 * Why the oldest is read with the count: a count alone cannot say whether the backlog is moving,
 * and the age is the only column that tells a recent arrival from a stalled one.
 */
export async function readPendingSummary(): Promise<{
  readonly count: number;
  readonly oldestAt: Date | null;
}> {
  const unscored = { submission_results: { some: { score: null } } };
  const [count, oldest] = await Promise.all([
    prisma.submissions.count({ where: unscored }),
    prisma.submissions.findFirst({
      where: unscored,
      select: { timestamp: true },
      orderBy: { timestamp: 'asc' },
    }),
  ]);
  return { count, oldestAt: oldest?.timestamp ?? null };
}

/**
 * The contest clock: how many run now, how many close today, and when the next one closes.
 *
 * Why one read for three facts: they are computed from the same two columns, so a separate query
 * per fact could disagree with itself about which contests are running.
 */
export async function readContestSummary(): Promise<ContestSummary> {
  const now = new Date();
  const endOfDay = new Date(now);
  endOfDay.setHours(23, 59, 59, 999);
  const [active, closingToday, next] = await Promise.all([
    prisma.contests.count({ where: { start: { lte: now }, stop: { gte: now } } }),
    prisma.contests.count({ where: { stop: { gte: now, lte: endOfDay } } }),
    prisma.contests.findFirst({ where: { stop: { gte: now } }, orderBy: { stop: 'asc' }, select: { stop: true } }),
  ]);
  return { active, closingToday, nextStopAt: next?.stop ?? null };
}

/**
 * Unanswered contest questions: the ones a competitor is still waiting on.
 *
 * Why ignored rows are excluded: an ignored question was deliberately set aside, so counting it as
 * waiting would keep a number alive that nobody intends to answer.
 */
export async function readQuestionsWaiting(): Promise<{ readonly count: number; readonly oldestAt: Date | null }> {
  const open = { reply_timestamp: null, ignored: false };
  const [count, oldest] = await Promise.all([
    prisma.questions.count({ where: open }),
    prisma.questions.findFirst({ where: open, select: { question_timestamp: true }, orderBy: { question_timestamp: 'asc' } }),
  ]);
  return { count, oldestAt: oldest?.question_timestamp ?? null };
}

/** Audit rows written since midnight: what the panel itself did today. */
export async function readAdminActionsToday(now: Date = new Date()): Promise<number> {
  const startOfDay = new Date(now);
  startOfDay.setHours(0, 0, 0, 0);
  return prisma.audit_log.count({ where: { timestamp: { gte: startOfDay } } });
}
