import { Card } from '@/components/core/Card';
import { Stack } from '@/components/core/Layout';
import { Text } from '@/components/core/Typography';
import { RankingConfigSurface } from '@/components/ranking/RankingConfigSurface';
import { RankingHidesList } from '@/components/ranking/RankingHidesList';
import { RankingOverrideList } from '@/components/ranking/RankingOverrideList';
import { RankingOverrideSurface } from '@/components/ranking/RankingOverrideSurface';
import { RankingShardTabs } from '@/components/ranking/RankingShardTabs';
import { getDictionary } from '@/i18n';
import type { Dictionary } from '@/lib/dictionary';
import { authorizeRoutePage } from '@/lib/navigation/page-authorization';
import {
  loadRankingBoardContests,
  loadRankingHides,
  loadRankingOverrideOptions,
  loadRankingOverrides,
  loadRankingShards,
  loadRankingShownTargets,
} from '@/lib/api/server/ranking';
import type {
  RankingHide,
  RankingOverride,
  RankingOverrideOptions,
  RankingShard,
  ShownTarget,
} from '@/lib/api/contracts';

type SearchParams = Record<string, string | string[] | undefined>;
type RankingCopy = Dictionary['ranking'];

function readShardParam(query: SearchParams): string | undefined {
  const raw = query.shard;
  return Array.isArray(raw) ? raw[0] : raw;
}

function selectShard(shards: readonly RankingShard[], raw: string | undefined): RankingShard | null {
  if (shards.length === 0) return null;
  const requested = Number(raw);
  return shards.find((shard) => shard.shard === requested) ?? shards[0];
}

function rowsForShard(
  overrides: readonly RankingOverride[],
  shard: RankingShard,
  orphans: ReadonlySet<number>,
): RankingOverride[] {
  return overrides.filter(
    (override) => override.contestId === shard.contestId || orphans.has(override.contestId),
  );
}

function orphanContestIds(overrides: readonly RankingOverride[], shownContestIds: readonly number[]): ReadonlySet<number> {
  const shown = new Set(shownContestIds);
  return new Set(overrides.map((override) => override.contestId).filter((contestId) => !shown.has(contestId)));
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
  const shards = await loadRankingShards();
  const shard = selectShard(shards, readShardParam(query));
  if (shard === null) {
    return (
      <Stack gap={6}>
        <Card>
          <Text variant="muted">{copy.overrides.noShards}</Text>
        </Card>
      </Stack>
    );
  }
  const canOverride = effective.has('ranking:override');
  const [shown, choices, all, options, hides] = await Promise.all([
    loadRankingShownTargets(),
    loadRankingBoardContests(),
    loadRankingOverrides(),
    canOverride ? loadRankingOverrideOptions() : Promise.resolve(null),
    loadRankingHides(shard.contestId),
  ]);
  const orphans = orphanContestIds(all, shown.shownContestIds);
  const shownConfig: {
    readonly copy: RankingCopy;
    readonly canShow: boolean;
    readonly rows: readonly ShownTarget[];
    readonly choices: readonly { readonly id: number; readonly name: string }[];
  } = { copy, canShow: canOverride, rows: shown.targets, choices };
  const overrideCard: {
    readonly copy: RankingCopy;
    readonly shards: readonly RankingShard[];
    readonly shard: RankingShard;
    readonly canOverride: boolean;
    readonly overrides: readonly RankingOverride[];
    readonly orphans: ReadonlySet<number>;
    readonly options: RankingOverrideOptions | null;
  } = { copy, shards, shard, canOverride, overrides: all, orphans, options };
  const hidesCard: { readonly copy: RankingCopy; readonly hides: readonly RankingHide[] } = { copy, hides };
  return (
    <Stack gap={6}>
      <ShownConfig {...shownConfig} />
      <ShardOverrides {...overrideCard} />
      <ShardHides {...hidesCard} />
    </Stack>
  );
}

function ShownConfig({
  copy,
  canShow,
  rows,
  choices,
}: {
  readonly copy: RankingCopy;
  readonly canShow: boolean;
  readonly rows: readonly ShownTarget[];
  readonly choices: readonly { readonly id: number; readonly name: string }[];
}): React.JSX.Element {
  return <RankingConfigSurface copy={copy.shown} rows={rows} choices={choices} canShow={canShow} />;
}

function ShardOverrides({
  copy,
  shards,
  shard,
  canOverride,
  overrides,
  orphans,
  options,
}: {
  readonly copy: RankingCopy;
  readonly shards: readonly RankingShard[];
  readonly shard: RankingShard;
  readonly canOverride: boolean;
  readonly overrides: readonly RankingOverride[];
  readonly orphans: ReadonlySet<number>;
  readonly options: RankingOverrideOptions | null;
}): React.JSX.Element {
  return (
    <Card className="space-y-4">
      <Text as="h2" variant="h3">
        {copy.overrides.listTitle}
      </Text>
      <Text variant="muted">{copy.overrides.listHint}</Text>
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
        rows={rowsForShard(overrides, shard, orphans)}
        orphanContestIds={[...orphans]}
        canOverride={canOverride}
      />
    </Card>
  );
}

function ShardHides({
  copy,
  hides,
}: {
  readonly copy: RankingCopy;
  readonly hides: readonly RankingHide[];
}): React.JSX.Element {
  return (
    <Card className="space-y-4">
      <Text as="h2" variant="h3">
        {copy.hides.title}
      </Text>
      <Text variant="muted">{copy.hides.hint}</Text>
      <RankingHidesList copy={copy} hides={hides} />
    </Card>
  );
}
