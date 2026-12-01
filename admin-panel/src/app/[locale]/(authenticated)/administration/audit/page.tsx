import { getAuditLog } from '@/app/actions/audit';
import { AuditTable } from '@/components/audit/AuditTable';
import { SurfaceState } from '@/components/core/SurfaceState';
import { getDictionary } from '@/i18n';
import { readListSort } from '@/lib/list-sorting';
import { authorizeRoutePage } from '@/lib/navigation/page-authorization';

interface AuditSearchParams {
  page?: string;
  entity?: string;
  verb?: string;
  actorId?: string;
  result?: string;
  ip?: string;
  views?: string;
  search?: string;
  fromDate?: string;
  toDate?: string;
  sort?: string;
  dir?: string;
}

export default async function AuditPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<AuditSearchParams>;
}): Promise<React.JSX.Element> {
  const { locale } = await params;
  const dict = await getDictionary(locale);
  const effective = await authorizeRoutePage('administration.audit');
  const query = await searchParams;
  const page = Number(query.page) || 1;
  const sort = readListSort({ sort: query.sort, dir: query.dir });
  const result = await getAuditLog({
    page,
    entity: query.entity,
    verb: query.verb,
    actorId: query.actorId,
    result: query.result,
    ip: query.ip,
    showViews: query.views === 'all',
    search: query.search,
    fromDate: query.fromDate,
    toDate: query.toDate,
    sort,
  });
  if (!result.success) {
    return (
      <SurfaceState
        status={{
          kind: 'error',
          // Topic 23c-copy (N1, 2026-12-01): one line, so the server's own message rides the title
          // rather than a second sentence under it.
          title: result.error === undefined ? dict.audit.loadFailed : dict.audit.loadFailed + ': ' + result.error,
        }}
      />
    );
  }
  return (
    <AuditTable
      entries={result.data.entries}
      total={result.data.total}
      totalPages={result.data.totalPages}
      currentPage={page}
      filters={{
        entity: query.entity,
        verb: query.verb,
        actorId: query.actorId,
        result: query.result,
        ip: query.ip,
        showViews: query.views === 'all',
        search: query.search,
        fromDate: query.fromDate,
        toDate: query.toDate,
      }}
      dict={dict.audit}
      permissionKeys={[...effective]}
      sort={sort}
    />
  );
}
