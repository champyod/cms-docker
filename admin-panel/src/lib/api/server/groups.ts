import 'server-only';

import { groupsWithPermissionsResponseSchema, type GroupWithPermissions } from '@/lib/api/contracts';
import { serverApiRequest } from '@/lib/api/serverApiRequest';
import { listSortQuery, type ListSortInput } from '@/lib/list-sorting';

function sortQuery(sort: ListSortInput): string {
  const query = listSortQuery(sort);
  if (query.sort === undefined) return '';
  const params = new URLSearchParams({ sort: query.sort });
  if (query.dir !== undefined) params.set('dir', query.dir);
  return `?${params.toString()}`;
}

export async function loadGroupsWithPermissions(sort?: ListSortInput): Promise<GroupWithPermissions[]> {
  const response = await serverApiRequest(`/api/access/groups${sortQuery(sort)}`, {
    schema: groupsWithPermissionsResponseSchema,
  });
  return response.groups;
}
