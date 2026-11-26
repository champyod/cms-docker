import { getTasks } from '@/app/actions/tasks';
import { ListPage } from '@/components/patterns/ListPage';
import { EmptyState } from '@/components/core/EmptyState';
import { ListSearch } from '@/components/core/ListSearch';
import { TaskList } from '@/components/tasks/TaskList';
import { getDictionary } from '@/i18n';
import { fillPlaceholders } from '@/lib/fill-placeholders';
import { listBreadcrumbs } from '@/lib/navigation/breadcrumbs';
import { readListSort } from '@/lib/list-sorting';
import { checkPermission, getPermissions } from '@/lib/permissions';
import { FileText } from 'lucide-react';
import { notFound } from 'next/navigation';

export default async function TasksPage({
  params: paramsPromise,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ page?: string; search?: string; sort?: string; dir?: string }>;
}): Promise<React.JSX.Element> {
  const { locale } = await paramsPromise;
  const dict = await getDictionary(locale);
  const hasPermission = await checkPermission('task:list', false);

  // Why: return 404 for forbidden access so existence is indistinguishable from missing page
  if (!hasPermission) {
    notFound();
  }

  const permissions = await getPermissions();
  const query = await searchParams;
  const page = Number.parseInt(query.page ?? '1', 10) || 1;
  const search = query.search ?? '';
  const sort = readListSort({ sort: query.sort, dir: query.dir });

  const { tasks, totalPages, total } = await getTasks({ page, search, sort });
  const copy = dict.tasks.list;
  const isFiltered = search.trim().length > 0;

  return (
    <ListPage
      breadcrumbs={listBreadcrumbs(locale, 'direct', 'tasks.list', dict)}
      title={dict.tasks.title}
      description={dict.tasks.subtitle}
      controls={
        <ListSearch label={copy.searchLabel} placeholder={copy.searchPlaceholder} initial={search} />
      }
      count={fillPlaceholders(copy.count, { shown: tasks.length, total })}
      isEmpty={tasks.length === 0}
      emptyState={
        <EmptyState
          icon={FileText}
          title={isFiltered ? copy.emptyFiltered : copy.emptyTitle}
          description={isFiltered ? undefined : copy.emptyDescription}
        />
      }
    >
      <TaskList
        initialTasks={tasks}
        totalPages={totalPages}
        currentPage={page}
        permissionKeys={Array.from(permissions)}
        initialSort={sort}
      />
    </ListPage>
  );
}
