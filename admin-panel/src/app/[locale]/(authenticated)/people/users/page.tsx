import { notFound } from 'next/navigation';
import { ListPage } from '@/components/patterns/ListPage';
import { getUsers } from '@/app/actions/users';
import { UserList } from '@/components/users/UserList';
import { UserListHeader } from '@/components/users/UserListHeader';
import { getDictionary } from '@/i18n';
import { readListSort, type ListSortInput } from '@/lib/list-sorting';
import type { Dictionary } from '@/lib/dictionary';
import { fillPlaceholders } from '@/lib/fill-placeholders';
import { isLocale } from '@/lib/locales';
import { listBreadcrumbs } from '@/lib/navigation/breadcrumbs';
import { ROUTE_REGISTRY } from '@/lib/navigation/registry';
import type { RouteDescriptor } from '@/lib/navigation/types';
import { prisma } from '@/lib/prisma';
import { AuthorizationError } from '@/lib/server/authorization';
import { hasEffectivePermission } from '@/lib/permission-engine';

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

function usersRouteDescriptor(): RouteDescriptor {
  const usersRoute = ROUTE_REGISTRY.find((route) => route.id === 'people.users');
  if (!usersRoute) notFound();
  return usersRoute;
}

interface UsersListPage {
  readonly result: Awaited<ReturnType<typeof getUsers>>;
  readonly search: string;
  readonly contests: Array<{ id: number; name: string }>;
  readonly canReadContests: boolean;
  readonly sort: ListSortInput;
}

// Contest options are a separate read, and a user:list-only reader must not receive the payload.
async function loadUsersListPage(
  searchParams: Promise<{ page?: string; search?: string; perPage?: string; sort?: string; dir?: string }>,
): Promise<UsersListPage> {
  const query = await searchParams;
  const search = query.search ?? '';
  const sort = readListSort({ sort: query.sort, dir: query.dir });
  let result: Awaited<ReturnType<typeof getUsers>>;
  try {
    result = await getUsers({
      page: Number(query.page) || 1,
      search,
      perPage: Number(query.perPage) || 20,
      sort,
    });
  } catch (error: unknown) {
    if (error instanceof AuthorizationError && error.status === 403) notFound();
    throw error;
  }
  const canReadContests = hasEffectivePermission(result.effectivePermissions, 'contest:read');
  const contests = canReadContests
    ? await prisma.contests.findMany({
        select: { id: true, name: true },
        orderBy: { id: 'desc' },
      })
    : [];
  return { result, search, contests, canReadContests, sort };
}

export default async function PeopleUsersPage({ params, searchParams }: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ page?: string; search?: string; perPage?: string; sort?: string; dir?: string }>;
}): Promise<React.JSX.Element> {
  const { locale } = await params;
  // A locale the panel does not ship is not a page it serves, so it is refused rather than cast.
  if (!isLocale(locale)) notFound();
  const dict = await getDictionary(locale);
  const usersLabel = labelForDescriptor(dict, usersRouteDescriptor());
  const { result, search, contests, canReadContests } = await loadUsersListPage(searchParams);
  return (
    <ListPage
      breadcrumbs={listBreadcrumbs(locale, 'people', 'people.users', dict)}
      title={usersLabel}
      description={dict.users.subtitle}
      // The search sits inside the list because its toolbar also owns per-page and the bulk entry,
      // which are client state; the count still belongs to the frame, beside the title.
      count={fillPlaceholders(dict.users.list.count, { shown: result.users.length, total: result.total })}
      listOwnsEmpty
      actions={
        <UserListHeader
          contests={contests}
          canReadContests={canReadContests}
          permissionKeys={[...result.effectivePermissions]}
          navigation={dict.navigation}
          locale={locale}
          docsLabel={dict.docs.viewDocumentation}
        />
      }
    >
      <UserList
        initialUsers={result.users}
        totalPages={result.totalPages}
        currentPage={result.currentPage}
        perPage={result.perPage}
        initialSearch={search}
        initialSort={result.sort}
        contests={contests}
        canReadContests={canReadContests}
        navigation={dict.navigation}
        permissionKeys={[...result.effectivePermissions]}
        locale={locale}
      />
    </ListPage>
  );
}
