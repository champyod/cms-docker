import { getContests } from '@/app/actions/contests';
import { ContestList } from '@/components/contests/ContestList';
import { ContestListActions } from '@/components/contests/ContestListActions';
import { ListPage } from '@/components/patterns/ListPage';
import { EmptyState } from '@/components/core/EmptyState';
import { ListSearch } from '@/components/core/ListSearch';
import { getDictionary } from '@/i18n';
import { fillPlaceholders } from '@/lib/fill-placeholders';
import { readListSort } from '@/lib/list-sorting';
import { checkPermission, getPermissions } from '@/lib/permissions';
import { ACTION_PERMISSIONS, hasEffectivePermission } from '@/lib/permission-engine';
import { listBreadcrumbs } from '@/lib/navigation/breadcrumbs';
import { Trophy } from 'lucide-react';
import { notFound } from 'next/navigation';

export default async function ContestsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ page?: string; search?: string; sort?: string; dir?: string }>;
}): Promise<React.JSX.Element> {
  const { locale } = await params;
  const dict = await getDictionary(locale);
  const hasPermission = await checkPermission('contest:list', false);

  // Why: return 404 for forbidden access so existence is indistinguishable from missing page
  if (!hasPermission) {
    notFound();
  }

  const permissions = await getPermissions();
  const query = await searchParams;
  const page = Number(query.page) || 1;
  const search = query.search ?? '';
  const sort = readListSort({ sort: query.sort, dir: query.dir });

  const { contests, totalPages, total } = await getContests({ page, search, sort });
  const copy = dict.contests.list;
  const isFiltered = search.trim().length > 0;

  return (
    <ListPage
      breadcrumbs={listBreadcrumbs(locale, 'direct', 'contests.list', dict)}
      title={dict.contests.title}
      actions={
        <ContestListActions
          locale={locale}
          canCreate={hasEffectivePermission(new Set(permissions), ACTION_PERMISSIONS.createContest)}
          permissionKeys={Array.from(permissions)}
          createLabel={copy.create}
          documentationLabel={copy.documentation}
        />
      }
      controls={
        <ListSearch label={copy.searchLabel} placeholder={copy.searchPlaceholder} initial={search} />
      }
      count={fillPlaceholders(copy.count, { shown: contests.length, total })}
      isEmpty={contests.length === 0}
      // A filtered list must not tell the reader to create a contest that already exists.
      emptyState={
        // Topic 23a-copy (2026-12-01, E1): the absence and the control. The explanation line is gone,
        // because a reader who can create the thing is offered the button in the page header.
        <EmptyState icon={Trophy} title={isFiltered ? copy.emptyFiltered : copy.emptyTitle} />
      }
    >
      <ContestList
        initialContests={contests}
        totalPages={totalPages}
        currentPage={page}
        permissionKeys={Array.from(permissions)}
        initialSort={sort}
      />
    </ListPage>
  );
}
