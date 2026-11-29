import type { ReactNode } from 'react';

import { SurfaceHeader } from '@/components/core/SurfaceHeader';
import { SurfaceState, type SurfaceStatus } from '@/components/core/SurfaceState';
import { SurfaceTabs } from '@/components/core/SurfaceTabs';
import type { BreadcrumbItem, RouteTab } from '@/lib/navigation/types';
import { cn } from '@/lib/utils';

export interface DetailSurfaceProps {
  readonly breadcrumbs: readonly BreadcrumbItem[];
  readonly title: ReactNode;
  readonly status?: SurfaceStatus;
  readonly tabs: readonly RouteTab[];
  readonly actions?: ReactNode;
  readonly children: ReactNode;
  readonly className?: string;
}

export function DetailSurface({
  breadcrumbs,
  title,
  status,
  tabs,
  actions,
  children,
  className,
}: DetailSurfaceProps): React.JSX.Element {
  const hasBlockingStatus = status !== undefined && status.kind !== 'idle' && status.kind !== 'info';
  return (
    <section
      data-surface="detail"
      className={cn(
        'w-full space-y-5 pb-[env(safe-area-inset-bottom)] md:pb-0',
        className,
      )}
    >
      <SurfaceHeader
        breadcrumbs={breadcrumbs}
        title={title}
        actions={actions}
        status={<SurfaceState status={status} />}
      />
      <SurfaceTabs tabs={tabs} />
      {!hasBlockingStatus && <div className="min-w-0">{children}</div>}
    </section>
  );
}
