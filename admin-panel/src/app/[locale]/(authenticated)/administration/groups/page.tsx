import { listGroupsWithPermissions } from '@/app/actions/adminPermissions';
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
  const result = await listGroupsWithPermissions(sort);
  if (!result.success) {
    return (
      <SurfaceState
        status={{
          kind: 'error',
          // Topic 23c-copy (N1, 2026-12-01): one line, so the server's own message rides the title
          // rather than a second sentence under it.
          title: result.error === undefined ? dict.groups.loadFailed : dict.groups.loadFailed + ': ' + result.error,
        }}
      />
    );
  }
  return (
    <GroupList
      groups={result.data}
      permissionKeys={[...effective]}
      dict={dict.groups}
      sort={sort}
    />
  );
}
