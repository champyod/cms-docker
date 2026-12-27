import { notFound } from 'next/navigation';
import { AuthorizationError, requirePermission } from '@/lib/server/authorization';
import { isRoutePermitted } from '@/lib/navigation/permissions';
import { ROUTE_REGISTRY } from '@/lib/navigation/registry';
import type { RouteId } from '@/lib/navigation/types';
import { loadContestCountdown } from '@/lib/api/server/contests';
import { parseRecordId, readRecordOrNotFound } from '@/lib/queries/record-access';
import { ContestCountdownTab } from '@/components/contests/contest-detail/ContestCountdownTab';
import { resolveCountdownAmbientConfig } from '@/lib/contest-ambient-config';
import { serverNowMs } from '@/lib/server-clock';

type ContestRouteProps = {
  params: Promise<{ locale: string; id: string }>;
};

// Why: the reader enforces the same keys, but the page must resolve the exact
// registry route first so a disabled or narrowed descriptor 404s before data.
async function authorizeContestTab(routeId: RouteId): Promise<ReadonlySet<string>> {
  const route = ROUTE_REGISTRY.find((candidate) => candidate.id === routeId);
  if (!route || !route.enabled) notFound();
  try {
    let effective: ReadonlySet<string> = new Set<string>();
    for (const key of route.permission.all ?? []) effective = await requirePermission(key);
    if (!isRoutePermitted(route, effective)) notFound();
    return effective;
  } catch (error: unknown) {
    if (error instanceof AuthorizationError && error.status === 403) notFound();
    throw error;
  }
}

export default async function ContestCountdownPage({ params }: ContestRouteProps) {
  const { id } = await params;
  const contestId = parseRecordId(id);
  if (contestId === null) notFound();
  await authorizeContestTab('contests.tabs.countdown');
  const data = await readRecordOrNotFound(() => loadContestCountdown(contestId));
  // The tuning is read here rather than in the Client Component, so the values are the
  // deployment's own and not a build-time constant baked into the browser bundle.
  return (
    <ContestCountdownTab
      data={data}
      ambientConfig={resolveCountdownAmbientConfig()}
      initialNowMs={serverNowMs()}
    />
  );
}
