import { notFound } from 'next/navigation';
import { loadEvaluationLaneBoard } from '@/lib/api/server/evaluation';
import type { LaneBoard as LaneBoardData } from '@/lib/api/contracts';
import { PageSurface } from '@/components/core/PageSurface';
import { LaneBoard } from '@/components/submissions/LaneBoard';
import { LiveRefresh } from '@/lib/live/live-refresh';
import { getDictionary } from '@/i18n';
import type { Dictionary } from '@/lib/dictionary';
import { listBreadcrumbs } from '@/lib/navigation/breadcrumbs';
import { authorizeRoutePage } from '@/lib/navigation/page-authorization';
import { ROUTE_REGISTRY } from '@/lib/navigation/registry';
import type { RouteDescriptor, RouteId } from '@/lib/navigation/types';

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

// Why: a descriptor that is missing or still disabled has no proven physical
// route, so the page conceals itself instead of rendering an orphaned surface.
function evaluationRouteDescriptor(routeId: RouteId): RouteDescriptor {
  const descriptor = ROUTE_REGISTRY.find((route) => route.id === routeId);
  if (!descriptor?.enabled) notFound();
  return descriptor;
}

async function loadLanesPage(): Promise<{ board: LaneBoardData; permissionKeys: string[] }> {
  const effective = await authorizeRoutePage('evaluation.lanes');
  return { board: await loadEvaluationLaneBoard(), permissionKeys: [...effective] };
}

export default async function EvaluationLanesPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<React.JSX.Element> {
  const { locale } = await params;
  const dict = await getDictionary(locale);
  const lanesLabel = labelForDescriptor(dict, evaluationRouteDescriptor('evaluation.lanes'));
  const { board, permissionKeys } = await loadLanesPage();
  return (
    <PageSurface
      breadcrumbs={listBreadcrumbs(locale, 'evaluation', 'evaluation.lanes', dict)}
      title={lanesLabel}
      description={dict.submissions.lanesDescription}
      actions={<LiveRefresh url="/api/evaluation/lanes/stream" />}
    >
      <LaneBoard board={board} permissionKeys={permissionKeys} />
    </PageSurface>
  );
}
