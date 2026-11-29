import type { ReactNode } from 'react';

import { SurfaceHeader } from '@/components/core/SurfaceHeader';
import { SurfaceState, type SurfaceStatus } from '@/components/core/SurfaceState';
import type { BreadcrumbItem } from '@/lib/navigation/types';
import { cn } from '@/lib/utils';

export interface PageSurfaceProps {
  readonly breadcrumbs: readonly BreadcrumbItem[];
  readonly title: ReactNode;
  readonly actions?: ReactNode;
  readonly status?: SurfaceStatus;
  readonly children: ReactNode;
  readonly className?: string;
}

// Topic 13: full width, one title, no subtitle, and the first block 20px below the header.
// The gap is a frame value, not a ladder step, so it is written as the 20px utility.
export function PageSurface({
  breadcrumbs,
  title,
  actions,
  status,
  children,
  className,
}: PageSurfaceProps): React.JSX.Element {
  const hasBlockingStatus = status !== undefined && status.kind !== 'idle';
  return (
    <section
      data-surface="page"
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
      {!hasBlockingStatus && <div className="min-w-0">{children}</div>}
    </section>
  );
}
