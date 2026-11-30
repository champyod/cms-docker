import { getDictionary } from '@/i18n';
import { fillPlaceholders } from '@/lib/fill-placeholders';
import { listBreadcrumbs } from '@/lib/navigation/breadcrumbs';
import { authorizeRoutePage } from '@/lib/navigation/page-authorization';
import { getDailyScoredCounts, getDailySubmissionCounts, getStats } from '@/lib/dashboard-reads';
import {
  readAdminActionsToday,

  readBackupSummary,
  readContestSummary,
  readPendingSummary,
  readProductSummary,
  readQuestionsWaiting,
} from '@/lib/dashboard-extras';

import { readLoginLockouts } from '@/app/actions/securityBlocks';
import { DashboardPage } from '@/components/patterns/DashboardPage';
import { DashboardWorkbench } from '@/components/patterns/DashboardWorkbench';
import { DailyActivityChart } from '@/components/dashboard/DailyActivityChart';
import { AttentionList, type AttentionItem } from '@/components/dashboard/AttentionList';
import { SystemSummary, type SystemSummaryItem } from '@/components/dashboard/SystemSummary';
import { TrendBars } from '@/components/core/charts/TrendBars';

type DashboardAttentionItem = AttentionItem & {
  readonly domain: 'contest' | 'security' | 'administration';
};

/** Whole hours and minutes between now and an instant, in the reader's words. */
function distance(from: Date, to: Date): string {
  const minutes = Math.max(0, Math.round((to.getTime() - from.getTime()) / 60000));
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}

export default async function DashboardRoute({
  params: paramsPromise,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await paramsPromise;
  const dict = await getDictionary(locale);
  const copy = dict.dashboard;
  // The route gate's own set is what every block below is pruned by.
  const permissions = await authorizeRoutePage('home');

  const canSeeSubmissions = permissions.has('submission:read');
  const canSeeContests = permissions.has('contest:read');
  const canSeeBackups = permissions.has('backup:list');
  const canSeeTasks = permissions.has('task:list');
  const canSeeEvaluation = permissions.has('evaluation:list');
  const canSeeSecurity = permissions.has('security:read');
  const canSeeLockouts = canSeeSecurity && permissions.has('lockout:read');
  // Topic 14b-5a: the recorded ten summaries. Questions ride the contest read and actions ride the
  // audit read, so each needs its own key beside the page's.
  const canSeeQuestions = permissions.has('question:read');
  const canSeeAudit = permissions.has('audit:list');
  // scored_at belongs to submission_results, whose read verb owns the column.
  const canSeeScored = permissions.has('submissionresult:read');

  const [stats, dailyCounts, scoredCounts, pending, clock, backup, product, lockouts, questions, adminActions] =
    await Promise.all([
      getStats(),
      canSeeSubmissions ? getDailySubmissionCounts() : Promise.resolve([]),
      canSeeScored ? getDailyScoredCounts() : Promise.resolve([]),
      canSeeSubmissions ? readPendingSummary() : Promise.resolve(null),
      canSeeContests ? readContestSummary() : Promise.resolve(null),
      canSeeBackups ? readBackupSummary() : Promise.resolve(null),
      canSeeTasks ? readProductSummary() : Promise.resolve(null),
      canSeeLockouts ? readLoginLockouts() : Promise.resolve(null),
      canSeeQuestions ? readQuestionsWaiting() : Promise.resolve(null),
      canSeeAudit ? readAdminActionsToday() : Promise.resolve(null),
    ]);

  const now = new Date();
  const attentionItems: readonly (DashboardAttentionItem | null)[] = [
    pending !== null && pending.count > 0
      ? {
          id: 'pending',
          domain: 'contest',
          value: pending.count,
          sentence: copy.answersToCheck,
          detail:
            pending.oldestAt !== null
              ? fillPlaceholders(copy.oldestWaiting, { age: distance(pending.oldestAt, now) })
              : undefined,
          action: copy.review,
        }
      : null,
    clock !== null && clock.closingToday > 0
      ? {
          id: 'closing',
          domain: 'contest',
          value: clock.closingToday,
          sentence: copy.contestEndsToday,
          detail:
            clock.nextStopAt !== null
              ? fillPlaceholders(copy.nextDeadline, { time: distance(now, clock.nextStopAt) })
              : undefined,
          action: copy.open,
        }
      : null,
    canSeeEvaluation
      ? { id: 'queue', domain: 'contest', value: copy.judgeQueue, sentence: copy.judgeQueue, action: copy.queue }
      : null,
    lockouts !== null && lockouts.length > 0
      ? {
          id: 'lockouts',
          domain: 'security',
          value: lockouts.length,
          sentence: copy.lockoutsCount,
          detail:
            lockouts[0] !== undefined
              ? fillPlaceholders(copy.oldestWaiting, { age: distance(lockouts[0].startedAt, now) })
              : undefined,
          action: copy.open,
        }
      : null,
  ];
  const attention = attentionItems.filter(
    (item): item is DashboardAttentionItem => item !== null,
  );

  const attentionGroups = [
    {
      id: 'contest',
      label: copy.contestDomain,
      items: attention.filter((item) => item.domain === 'contest'),
    },
    {
      id: 'security',
      label: copy.securityDomain,
      items: attention.filter((item) => item.domain === 'security'),
    },
    {
      id: 'administration',
      label: copy.administrationDomain,
      items: attention.filter((item) => item.domain === 'administration'),
    },
  ].filter((group) => group.items.length > 0);

  // Topic 14b-5a (owner's choice 2026-11-30): the strip states the ten summaries row 14b-5 recorded,
  // in that order, each pruned by the permission its read needs.
  //
  // Why "services" is absent and is the only one absent: the panel's only running/total source is
  // getServiceStatus, which writes an audit row per call, so putting it on every dashboard load would
  // flood the trail it feeds. A summary of services needs a read that does not audit itself; that is
  // recorded rather than faked with a number.
  const system: SystemSummaryItem[] = [
    canSeeEvaluation
      ? { id: 'judgeQueue', label: copy.judgeQueue, value: stats.queuedSubmissions, action: copy.queue }
      : null,
    canSeeSubmissions
      ? { id: 'answersSent', label: copy.answersSent, value: stats.submissionsCount, action: copy.open }
      : null,
    pending !== null
      ? { id: 'answersToCheck', label: copy.answersToCheck, value: pending.count, action: copy.open }
      : null,
    clock !== null && clock.nextStopAt !== null
      ? {
          id: 'nextDeadline',
          label: copy.nextDeadlineLabel,
          // The template names the instant, so the label must too; both come from the dictionary.
          value: fillPlaceholders(copy.nextDeadline, { time: distance(now, clock.nextStopAt) }),
          action: copy.open,
        }
      : null,
    stats.activeContesters > 0
      ? { id: 'people', label: copy.peopleTakingPart, value: stats.activeContesters, action: copy.open }
      : null,
    questions !== null
      ? { id: 'questionsWaiting', label: copy.questionsWaiting, value: questions.count, action: copy.open }
      : null,
    backup !== null
      ? {
          id: 'backup',
          label: copy.backupSummary,
          value:
            backup.lastStartedAt !== null
              ? distance(backup.lastStartedAt, now)
              : copy.backupNever,
          broken: backup.lastStatus !== null && backup.lastStatus !== 'success',
          action: copy.open,
        }
      : null,
    adminActions !== null
      ? { id: 'adminActions', label: copy.adminActions, value: adminActions, action: copy.open }
      : null,
    product !== null
      ? { id: 'tasks', label: copy.tasksTotal, value: product.tasks, action: copy.open }
      : null,
  ].filter((item) => item !== null);

  return (
    <DashboardPage
      breadcrumbs={listBreadcrumbs(locale, 'direct', 'home', dict)}
      title={copy.welcome}
      locale={locale}
    >
      <DashboardWorkbench
        primary={
          canSeeSubmissions ? (
            <DailyActivityChart
              title={copy.submissionsPerDay}
              points={[...dailyCounts]}
              todayLabel={copy.today}
              formatMean={(mean) => fillPlaceholders(copy.dayMean, { count: Math.round(mean) })}
              axis={[
                dailyCounts[0]?.label ?? '',
                dailyCounts[Math.floor(dailyCounts.length / 2)]?.label ?? '',
                dailyCounts.at(-1)?.label ?? '',
              ]}
            />
          ) : (
            <TrendBars label={copy.tasksTotal} points={[{ label: copy.tasksTotal, value: product?.tasks ?? 0 }]} />
          )
        }
        secondary={
          canSeeScored && scoredCounts.length > 0 ? (
            <DailyActivityChart
              title={copy.scoredPerDay}
              points={[...scoredCounts]}
              todayLabel={copy.today}
              formatMean={(mean) => fillPlaceholders(copy.dayMean, { count: Math.round(mean) })}
              axis={[
                scoredCounts[0]?.label ?? '',
                scoredCounts[Math.floor(scoredCounts.length / 2)]?.label ?? '',
                scoredCounts.at(-1)?.label ?? '',
              ]}
            />
          ) : undefined
        }
        attention={<AttentionList title={copy.attentionTitle} groups={attentionGroups} />}
        system={<SystemSummary title={copy.systemTitle} items={system} />}
      />
    </DashboardPage>
  );
}
