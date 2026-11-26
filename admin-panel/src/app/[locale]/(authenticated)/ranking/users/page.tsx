import { getRankingOverrideOptions } from '@/app/actions/ranking';
import { getShownTargetChoices, getShownTargets } from '@/app/actions/rankingConfig';
import { getRankingOverrides, type RankingOverride } from '@/app/actions/rankingOverrides';
import { BoardPage } from '@/components/patterns/BoardPage';
import { RankingConfigSurface } from '@/components/ranking/RankingConfigSurface';
import { RankingHidesList } from '@/components/ranking/RankingHidesList';
import { RankingOverrideList } from '@/components/ranking/RankingOverrideList';
import { RankingOverrideSurface } from '@/components/ranking/RankingOverrideSurface';
import { RankingShardTabs } from '@/components/ranking/RankingShardTabs';
import { getDictionary } from '@/i18n';
import type { Dictionary } from '@/lib/dictionary';
import { authorizeRoutePage } from '@/lib/navigation/page-authorization';
import { readBoardHides } from '@/lib/ranking-hides';
import { readOrphanContestIds } from '@/lib/ranking-orphans';
import { readRankingShards, selectShard, type RankingShard } from '@/lib/ranking-shards';

type SearchParams = Record<string, string | string[] | undefined>;
type RankingCopy = Dictionary['ranking'];

function readShardParam(query: SearchParams): string | undefined {
  const raw = query.shard;
  return Array.isArray(raw) ? raw[0] : raw;
}

/**
 * WHY the orphans ride beside the shard's own rows: a row filed under a contest no enabled binding
 * serves never appears in a shard-scoped list, which is exactly why it went unnoticed — the list
 * that is meant to show the operator what applies has to show what silently does not.
 */
function rowsForShard(
  overrides: readonly RankingOverride[],
  shard: RankingShard,
  orphans: ReadonlySet<number>,
): RankingOverride[] {
  return overrides.filter(
    (override) => override.contestId === shard.contestId || orphans.has(override.contestId),
  );
}

/**
 * The board's config, mounted ahead of the override surface it precedes.
 *
 * WHY on this page and not a route of its own: the two surfaces answer one question in two
 * halves — what the board shows, then what wins over it — and an operator who can only find one
 * of them reads the other as the same control. The config half is gated on the same write
 * permission, because choosing what the board shows is the same act of control.
 */
async function ShownConfig({
  copy,
  canShow,
}: {
  readonly copy: RankingCopy;
  readonly canShow: boolean;
}): Promise<React.JSX.Element> {
  const [rows, choices] = await Promise.all([getShownTargets(), getShownTargetChoices()]);
  return (
    <RankingConfigSurface copy={copy.shown} rows={rows} choices={choices} canShow={canShow} />
  );
}

interface ShardOverridesProps {
  readonly copy: RankingCopy;
  readonly shards: readonly RankingShard[];
  readonly shard: RankingShard;
  readonly canOverride: boolean;
}

/** The toolbar and its diff pinned on top, the shard's list taking the rest; shape V2. */
async function ShardOverrides({ copy, shards, shard, canOverride }: ShardOverridesProps): Promise<React.JSX.Element> {
  const all = await getRankingOverrides();
  const orphans = await readOrphanContestIds(all);
  const options = canOverride ? await getRankingOverrideOptions() : null;
  return (
    <>
      <p className="text-sm font-normal text-muted-foreground">{copy.overrides.listHint}</p>
      <RankingShardTabs shards={shards} activeShard={shard.shard} copy={copy.overrides} />
      {canOverride && options !== null ? (
        <RankingOverrideSurface
          copy={copy.overrides}
          contestId={shard.contestId}
          targetKind="user"
          targetKey=""
          userKeys={options.userKeys}
          teamKeys={options.teamKeys}
          contestKeys={options.contestKeys}
          taskKeys={options.taskKeys}
        />
      ) : null}
      <RankingOverrideList
        copy={copy.overrides}
        rows={rowsForShard(all, shard, orphans)}
        orphanContestIds={[...orphans]}
        canOverride={canOverride}
      />
    </>
  );
}

/**
 * What the shard's board hides, beside the rows that ask it to.
 *
 * WHY on this page and not a route of its own: the override list answers "what did the operator
 * file" and this answers "what did the board drop" — two halves of one question, and they differ
 * exactly where it matters, because a participation flag hides a row with no override row at all.
 * A separate route would make the operator remember which of the two to open.
 */
async function ShardHides({
  copy,
  shard,
}: {
  readonly copy: RankingCopy;
  readonly shard: RankingShard;
}): Promise<React.JSX.Element> {
  const hides = await readBoardHides(shard.contestId);
  return (
    <>
      <p className="text-sm font-normal text-muted-foreground">{copy.hides.hint}</p>
      <RankingHidesList copy={copy} hides={hides} />
    </>
  );
}

export default async function RankingOverridesPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<SearchParams>;
}): Promise<React.JSX.Element> {
  const [{ locale }, effective, query] = await Promise.all([
    params,
    authorizeRoutePage('ranking.users'),
    searchParams,
  ]);
  const copy = (await getDictionary(locale)).ranking;
  const shards = await readRankingShards();
  const shard = selectShard(shards, readShardParam(query));
  if (shard === null) {
    // No binding serves any contest, so the board has nothing to carry: say so in the one place a
    // section would have been, rather than drawing an empty frame.
    return (
      <BoardPage
        ownsHeader={false}
        sections={[{ id: 'no-shards', title: copy.overrides.listTitle, kind: 'ranking', empty: copy.overrides.noShards }]}
      />
    );
  }
  const canOverride = effective.has('ranking:override');
  return (
    <BoardPage
      ownsHeader={false}
      sections={[
        {
          id: 'shown',
          title: copy.shown.title,
          kind: 'shown',
          rows: <div className="p-3"><ShownConfig copy={copy} canShow={canOverride} /></div>,
        },
        {
          id: 'overrides',
          title: copy.overrides.listTitle,
          kind: 'overrides',
          rows: (
            <div className="space-y-3 p-3">
              <ShardOverrides copy={copy} shards={shards} shard={shard} canOverride={canOverride} />
            </div>
          ),
        },
        {
          id: 'hides',
          title: copy.hides.title,
          kind: 'hides',
          rows: <div className="space-y-3 p-3"><ShardHides copy={copy} shard={shard} /></div>,
        },
      ]}
    />
  );
}
