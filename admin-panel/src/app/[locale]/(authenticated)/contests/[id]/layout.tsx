import { notFound } from 'next/navigation';
import { getDictionary } from '@/i18n';
import { AuthorizationError, requirePermission } from '@/lib/server/authorization';
import { recordBreadcrumbs } from '@/lib/navigation/breadcrumbs';
import { isRoutePermitted } from '@/lib/navigation/permissions';
import { ROUTE_REGISTRY } from '@/lib/navigation/registry';
import { buildRoute } from '@/lib/navigation/routes';
import type { RouteDescriptor, RouteId, RouteTab } from '@/lib/navigation/types';
import type { Dictionary } from '@/lib/dictionary';
import { PageActionOutlet, PageActionScope } from '@/components/core/PageActionSlot';
import { DetailPage } from '@/components/patterns/DetailPage';
import { getContestDetailSummary } from '@/lib/queries/contest-detail';
import { parseRecordId, readRecordOrNotFound } from '@/lib/queries/record-access';
import { ContestDangerZone } from '@/components/contests/contest-detail/ContestDangerZone';
import { ContestRecordHeader } from '@/components/contests/contest-detail/ContestRecordHeader';
import { TimezoneProvider } from '@/components/layout/TimezoneProvider';
import { RecordTabRefreshRegistrar } from '@/hooks/useRecordTabRefresh';
import { formatInZone } from '@/lib/timezone';

/**
 * The window as one sentence in the record's own zone.
 *
 * WHY not the raw columns: `start` and `stop` are instants, and a record that shows them as two ISO
 * strings makes the reader do the zone conversion in their head, which is the conversion that goes
 * wrong. An unset bound is stated rather than rendered as an empty cell.
 */
function formatWindow(start: string | null, stop: string | null, zone: string | null): string {
  if (start === null && stop === null) return ', ';
  const at = (instant: string): string => formatInZone(instant, zone ?? undefined);
  if (start !== null && stop !== null) return `${at(start)} → ${at(stop)}`;
  return start !== null ? `${at(start)} →` : `→ ${at(stop as string)}`;
}

function getContestTabLabel(dictionary: Dictionary, routeId: RouteId): string {
  switch (routeId) {
    case 'contests.tabs.overview': return dictionary.navigation.contests.tabs.overview.label;
    case 'contests.tabs.tasks': return dictionary.navigation.contests.tabs.tasks.label;
    case 'contests.tabs.participants': return dictionary.navigation.contests.tabs.participants.label;
    case 'contests.tabs.communications': return dictionary.navigation.contests.tabs.communications.label;
    case 'contests.tabs.ranking': return dictionary.navigation.contests.tabs.ranking.label;
    case 'contests.tabs.settings': return dictionary.navigation.contests.tabs.settings.label;
    case 'contests.tabs.countdown': return dictionary.navigation.contests.tabs.countdown.label;
    default: return dictionary.navigation.contests.record.label;
  }
}

function buildContestTabs(
  locale: string,
  contestId: number,
  effective: ReadonlySet<string>,
  dictionary: Dictionary,
): readonly RouteTab[] {
  const record: RouteDescriptor | undefined = ROUTE_REGISTRY.find(
    (route) => route.id === 'contests.record',
  );
  if (!record || !record.enabled || !isRoutePermitted(record, effective)) notFound();

  return record.tabIds.flatMap((routeId: RouteId) => {
    const route = ROUTE_REGISTRY.find((candidate) => candidate.id === routeId);
    if (!route || !route.enabled || !isRoutePermitted(route, effective)) return [];
    return [{
      id: route.id,
      label: getContestTabLabel(dictionary, route.id),
      href: buildRoute(locale, route.id, { id: contestId }),
    } satisfies RouteTab];
  });
}

export default async function ContestDetailLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  const dictionary = await getDictionary(locale);
  const contestId = parseRecordId(id);
  if (contestId === null) notFound();

  let effective: ReadonlySet<string>;
  try {
    effective = await requirePermission('contest:read');
  } catch (error: unknown) {
    if (error instanceof AuthorizationError && error.status === 403) notFound();
    throw error;
  }

  const summary = await readRecordOrNotFound(() => getContestDetailSummary(contestId));
  // The window and the zone belong to the record, so every tab can read its numbers in place.
  const facts = [
    { id: 'state', label: dictionary.contests.facts.state, value: summary.is_active ? dictionary.contests.facts.active : dictionary.contests.facts.inactive },
    { id: 'window', label: dictionary.contests.facts.window, value: formatWindow(summary.start, summary.stop, summary.timezone) },
    { id: 'timezone', label: dictionary.contests.facts.timezone, value: summary.timezone ?? dictionary.contests.facts.timezoneUnset },
  ];
  // Tab hooks refresh through a registered router, so unit tests stay router-free.
  return (
    <TimezoneProvider timezone={summary.timezone}>
      <RecordTabRefreshRegistrar />
      <PageActionScope>
      <DetailPage
        breadcrumbs={recordBreadcrumbs(locale, 'direct', 'contests.record', 'contests.list', dictionary)}
        title={summary.name}
        actions={
          <>
            <ContestRecordHeader contestId={summary.id} name={summary.name} description={summary.description} isActive={summary.is_active} permissionKeys={summary.permissionKeys} />
            <PageActionOutlet />
          </>
        }
        tabs={buildContestTabs(locale, summary.id, effective, dictionary)}
        facts={facts}
      >
        {children}
        {/* Topic 20a: the one action that removes the record sits at its end, never beside the daily verbs. */}
        <ContestDangerZone contestId={summary.id} name={summary.name} permissionKeys={summary.permissionKeys} />
      </DetailPage>
      </PageActionScope>
    </TimezoneProvider>
  );
}
