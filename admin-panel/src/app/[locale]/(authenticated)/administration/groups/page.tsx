import { ServerApiError } from '@/lib/api/serverApiFetch';
import { loadGroupsWithPermissions } from '@/lib/api/server/groups';
import { SurfaceState } from '@/components/core/SurfaceState';
import { GroupList } from '@/components/groups/GroupList';
import { getDictionary } from '@/i18n';
import { readListSort } from '@/lib/list-sorting';
import { authorizeRoutePage } from '@/lib/navigation/page-authorization';

export default async function GroupsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ sort?: string; dir?: string }>;
}): Promise<React.JSX.Element> {
  const { locale } = await params;
  const query = await searchParams;
  const dict = await getDictionary(locale);
  const effective = await authorizeRoutePage('administration.groups');
  const sort = readListSort({ sort: query.sort, dir: query.dir });
  let groups;
  try {
    groups = await loadGroupsWithPermissions(sort);
  } catch (error) {
    if (!(error instanceof ServerApiError)) throw error;
    return (
      <SurfaceState
        status={{
          kind: 'error',
          title: dict.groups.loadFailed,
          description: error.message,
        }}
      />
    );
  }
  return (
    <GroupList
      groups={groups}
      permissionKeys={[...effective]}
      dict={dict.groups}
      sort={sort}
    />
  );
}
