import { notFound } from 'next/navigation';

import {
  getRankingOverrideOptions,
  getRankingUserDetail,
  type RankingTask,
  type RankingUserEntry,
} from '@/app/actions/ranking';
import { getRankingOverrides, type RankingOverride } from '@/app/actions/rankingOverrides';
import { EmptyState } from '@/components/core/EmptyState';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/core/Table';
import { DetailPage } from '@/components/patterns/DetailPage';
import { RankingOverrideList } from '@/components/ranking/RankingOverrideList';
import { RankingOverrideSurface } from '@/components/ranking/RankingOverrideSurface';
import { getDictionary } from '@/i18n';
import type { Dictionary } from '@/lib/dictionary';
import { authorizeRoutePage } from '@/lib/navigation/page-authorization';

type UsersCopy = Dictionary['ranking']['users'];
type RankingCopy = Dictionary['ranking'];
type OverrideOptions = Awaited<ReturnType<typeof getRankingOverrideOptions>>;

const EMPTY_VALUE = ', ';
const MUTED = 'text-muted-foreground';
const TOTAL_SCORE_PRECISION = 0;

function taskScore(entry: RankingUserEntry, task: RankingTask): string {
  const value = entry.taskScores[task.id];
  return value === undefined ? EMPTY_VALUE : value.toFixed(task.scorePrecision);
}

/**
 * The contest predicate stays even though the query is already scoped: this helper also filters by
 * target kind and key, and a predicate that relies on its caller narrowing the list breaks the
 * first time the list spans two contests.
 */
function userOverrides(
  overrides: readonly RankingOverride[],
  entry: RankingUserEntry,
): RankingOverride[] {
  return overrides.filter(
    (override) =>
      override.targetKind === 'user' &&
      override.targetKey === entry.username &&
      override.contestId === entry.contestId,
  );
}

function TaskScores({
  entry,
  tasks,
  copy,
}: {
  readonly entry: RankingUserEntry;
  readonly tasks: readonly RankingTask[];
  readonly copy: UsersCopy;
}): React.JSX.Element {
  return (
    <section className="space-y-2">
      <h3 className="text-lg font-medium text-foreground">{copy.taskScores}</h3>
      {tasks.length === 0 ? (
        <EmptyState title={copy.scoresEmpty} />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{copy.task}</TableHead>
              <TableHead>{copy.score}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tasks.map((task) => (
              <TableRow key={task.id}>
                <TableCell className="max-w-[200px]">
                  <span className="truncate block" title={task.title}>{task.name}</span>
                </TableCell>
                <TableCell className={`${MUTED} w-24 font-mono`}>{taskScore(entry, task)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}

interface OverrideSectionProps {
  readonly copy: RankingCopy;
  readonly entry: RankingUserEntry;
  readonly options: OverrideOptions | null;
  readonly overrides: readonly RankingOverride[];
  readonly canOverride: boolean;
}

/** The same toolbar and diff as the list page, narrowed to the one user this page is about. */
function OverrideSection({ copy, entry, options, overrides, canOverride }: OverrideSectionProps): React.JSX.Element {
  return (
    <section className="space-y-2">
      <h3 className="text-lg font-medium text-foreground">{copy.users.activeOverrides}</h3>
      {canOverride && options !== null ? (
        <RankingOverrideSurface
          copy={copy.overrides}
          contestId={entry.contestId}
          targetKind="user"
          targetKey={entry.username}
          userKeys={options.userKeys}
          teamKeys={options.teamKeys}
          contestKeys={options.contestKeys}
          taskKeys={options.taskKeys}
        />
      ) : null}
      <RankingOverrideList copy={copy.overrides} rows={overrides} orphanContestIds={[]} canOverride={canOverride} />
    </section>
  );
}

export default async function RankingUserDetailPage({
  params,
}: {
  params: Promise<{ locale: string; key: string }>;
}): Promise<React.JSX.Element> {
  const [{ locale, key }, effective] = await Promise.all([
    params,
    authorizeRoutePage('ranking.users'),
  ]);
  const copy = (await getDictionary(locale)).ranking;
  const detail = await getRankingUserDetail(key);
  if (detail === null) notFound();
  const canOverride = effective.has('ranking:override');
  const options = canOverride ? await getRankingOverrideOptions() : null;
  const overrides = userOverrides(await getRankingOverrides(detail.entry.contestId), detail.entry);
  return (
    <DetailPage
      ownsHeader={false}
      // The identity is a fact strip, so the archetype draws it and each term is read with its value.
      facts={[
        { id: 'name', label: copy.users.name, value: detail.entry.displayName },
        { id: 'username', label: copy.users.username, value: detail.entry.username },
        { id: 'team', label: copy.users.team, value: detail.entry.teamName ?? EMPTY_VALUE },
        { id: 'total', label: copy.users.total, value: detail.entry.totalScore.toFixed(TOTAL_SCORE_PRECISION) },
        { id: 'rank', label: copy.users.rank, value: String(detail.entry.rank) },
        { id: 'hidden', label: copy.users.hidden, value: detail.entry.hidden ? copy.users.hiddenYes : copy.users.hiddenNo },
      ]}
    >
      <TaskScores entry={detail.entry} tasks={detail.tasks} copy={copy.users} />
      <OverrideSection
        copy={copy}
        entry={detail.entry}
        options={options}
        overrides={overrides}
        canOverride={canOverride}
      />
    </DetailPage>
  );
}
