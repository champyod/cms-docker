import { loadTasksPage } from '@/lib/api/server/tasks';
import { PageSurface } from '@/components/core/PageSurface';
import { TaskList } from '@/components/tasks/TaskList';
import { getDictionary } from '@/i18n';
import { listBreadcrumbs } from '@/lib/navigation/breadcrumbs';
import { readListSort } from '@/lib/list-sorting';
import { authorizeRoutePage } from '@/lib/navigation/page-authorization';

export default async function TasksPage({
  params: paramsPromise,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ page?: string; search?: string; sort?: string; dir?: string }>;
}): Promise<React.JSX.Element> {
  const { locale } = await paramsPromise;
  const dict = await getDictionary(locale);
  const permissions = await authorizeRoutePage('tasks.list');
  const params = await searchParams;
  const page = parseInt(params.page || '1', 10);
  const search = params.search || '';
  const sort = readListSort({ sort: params.sort, dir: params.dir });

  const { tasks, totalPages } = await loadTasksPage({ page, search, sort });

  return (
    <PageSurface
      breadcrumbs={listBreadcrumbs(locale, 'workbench', 'tasks.list', dict)}
      title={dict.tasks.title}
      description={dict.tasks.subtitle}
    >
      <TaskList initialTasks={tasks} totalPages={totalPages} currentPage={page} permissionKeys={Array.from(permissions)} initialSort={sort} />
    </PageSurface>
  );
}
