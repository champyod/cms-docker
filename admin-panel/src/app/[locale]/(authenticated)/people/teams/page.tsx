import { notFound } from 'next/navigation';
import { PageSurface } from '@/components/core/PageSurface';
import { TeamList } from '@/components/teams/TeamList';
import { LiveRefresh } from '@/lib/live/live-refresh';
import { loadTeams } from '@/lib/api/server/teams';
import type { TeamSummary } from '@/lib/api/contracts';
import { getDictionary } from '@/i18n';
import type { Dictionary } from '@/lib/dictionary';
import { listBreadcrumbs } from '@/lib/navigation/breadcrumbs';
import { authorizeRoutePage } from '@/lib/navigation/page-authorization';
import { ROUTE_REGISTRY } from '@/lib/navigation/registry';
import type { RouteDescriptor } from '@/lib/navigation/types';
import { readListSort, type ListSortInput } from '@/lib/list-sorting';

function labelForDescriptor(dictionary: Dictionary, descriptor: RouteDescriptor): string {
  const label = descriptor.labelKey.split('.').reduce<unknown>((value, segment) => {
    if (typeof value !== 'object' || value === null) return undefined;
    return Reflect.get(value, segment);
  }, dictionary);
  if (typeof label !== 'string' || label.trim() === '') {
    throw new Error(`Missing navigation label: ${descriptor.labelKey}`);
  }
  return label;
}

function teamsRouteDescriptor(): RouteDescriptor {
  const teamsRoute = ROUTE_REGISTRY.find((route) => route.id === 'people.teams');
  if (!teamsRoute) notFound();
  return teamsRoute;
}

async function loadTeamsListPage(sort: ListSortInput): Promise<{
  readonly teams: readonly TeamSummary[];
  readonly effectivePermissions: ReadonlySet<string>;
}> {
  const effectivePermissions = await authorizeRoutePage('people.teams');
  return { teams: await loadTeams(sort), effectivePermissions };
}

export default async function PeopleTeamsPage({ params, searchParams }: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ sort?: string; dir?: string }>;
}): Promise<React.JSX.Element> {
  const { locale } = await params;
  const query = await searchParams;
  const dict = await getDictionary(locale);
  const teamsLabel = labelForDescriptor(dict, teamsRouteDescriptor());
  const sort = readListSort({ sort: query.sort, dir: query.dir });
  const { teams, effectivePermissions } = await loadTeamsListPage(sort);
  return (
    <PageSurface
      breadcrumbs={listBreadcrumbs(locale, 'people', 'people.teams', dict)}
      title={teamsLabel}
      description={dict.teams.subtitle}
      actions={<LiveRefresh url="/api/teams/stream" />}
    >
      <TeamList
        initialTeams={teams}
        permissionKeys={[...effectivePermissions]}
        navigation={dict.navigation}
        copy={dict.teams}
        docsLinkLabel={dict.docs.viewDocumentation}
        initialSort={sort}
      />
    </PageSurface>
  );
}
