import 'server-only';

import { adminListResponseSchema, type AdminRow } from '@/lib/api/contracts';
import { serverApiRequest } from '@/lib/api/serverApiRequest';
import { listSortQuery, type ListSortInput } from '@/lib/list-sorting';

function sortQuery(sort: ListSortInput): string {
  const query = listSortQuery(sort);
  if (query.sort === undefined) return '';
  const params = new URLSearchParams({ sort: query.sort });
  if (query.dir !== undefined) params.set('dir', query.dir);
  return `?${params.toString()}`;
}

export async function loadAdmins(sort?: ListSortInput): Promise<AdminRow[]> {
  const response = await serverApiRequest(`/api/admins${sortQuery(sort)}`, {
    schema: adminListResponseSchema,
  });
  return response.admins;
}
