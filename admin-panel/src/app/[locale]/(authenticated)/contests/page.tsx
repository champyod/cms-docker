import { loadContestsPage } from '@/lib/api/server/contests';
import { ContestList } from '@/components/contests/ContestList';
import { PageSurface } from '@/components/core/PageSurface';
import { getDictionary } from '@/i18n';
import { readListSort } from '@/lib/list-sorting';
import { authorizeRoutePage } from '@/lib/navigation/page-authorization';
import { listBreadcrumbs } from '@/lib/navigation/breadcrumbs';

export default async function ContestsPage({
  params,
  searchParams,
}: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<{ page?: string; search?: string; sort?: string; dir?: string }>;
}): Promise<React.JSX.Element> {
  const { locale } = await params;
  const dict = await getDictionary(locale);
  const permissions = await authorizeRoutePage('contests.list');
  const sParams = await searchParams;
  const page = Number(sParams.page) || 1;
  const search = sParams.search || '';
  const sort = readListSort({ sort: sParams.sort, dir: sParams.dir });

  const { contests, totalPages } = await loadContestsPage({ page, search, sort });

  return (
    <PageSurface
      breadcrumbs={listBreadcrumbs(locale, 'workbench', 'contests.list', dict)}
      title={dict.contests.title}
      description={dict.contests.subtitle}
    >
      <ContestList initialContests={contests} totalPages={totalPages} permissionKeys={Array.from(permissions)} initialSort={sort} />
    </PageSurface>
  );
}
