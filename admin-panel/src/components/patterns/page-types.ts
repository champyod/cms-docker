import type { ReactNode } from 'react';

import type { SurfaceStatus } from '@/components/core/SurfaceState';
import type { StatCardProps } from '@/components/patterns/StatGrid';
import type { BreadcrumbItem, RouteTab } from '@/lib/navigation/types';

/** Header slots every archetype shares; `children` is added per archetype. */
export interface PageSlots {
  readonly breadcrumbs?: readonly BreadcrumbItem[];
  readonly title?: ReactNode;
  readonly description?: ReactNode;
  readonly actions?: ReactNode;
  /** False when a module group above already renders the header. */
  readonly ownsHeader?: boolean;
  readonly children: ReactNode;
}

/** The header slots alone: the surface never sees a page's body. */
export type PageHeaderSlots = Omit<PageSlots, 'children'>;

/** Maps page slots onto the four header props a surface takes. */
export function surfaceProps(slots: PageHeaderSlots): {
  breadcrumbs: readonly BreadcrumbItem[];
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
} {
  return {
    breadcrumbs: slots.breadcrumbs ?? [],
    title: slots.title,
    description: slots.description,
    actions: slots.actions,
  };
}

export interface DashboardPageProps extends Omit<PageSlots, 'children'> {
  /** The system's state. Required: a dashboard that leads with numbers has stopped being one. */
  readonly state: ReactNode;
  readonly totals?: readonly StatCardProps[];
  readonly locale?: string;
  readonly children?: ReactNode;
}

export interface ListPageProps extends PageSlots {
  /** The controls that narrow the list, placed by the layout rather than the page. */
  readonly controls?: ReactNode;
  /** How many match against the whole set, rendered beside the controls and never in the table. */
  readonly count?: ReactNode;
  /** Required: a list with no stated empty reads exactly like a broken one. */
  readonly emptyState: ReactNode;
  /** True when nothing matches; the archetype renders `emptyState` instead of `children`. */
  readonly isEmpty?: boolean;
}

export interface DetailPageProps extends PageSlots {
  /** Identity facts as a definition list, so each label is read with its value. */
  readonly facts: readonly {
    readonly id: string;
    readonly label: ReactNode;
    readonly value: ReactNode;
  }[];
  readonly status?: SurfaceStatus;
  readonly tabs?: readonly RouteTab[];
  readonly sections?: ReactNode;
}

export interface SettingsPageProps extends Omit<PageSlots, 'children'> {
  /** Each group states its scope: without it a reader cannot tell what they are changing. */
  readonly groups: readonly {
    readonly id: string;
    readonly title: ReactNode;
    readonly scope: ReactNode;
    readonly children: ReactNode;
  }[];
  readonly children?: ReactNode;
}

export interface BoardPageProps extends Omit<PageSlots, 'children'> {
  /** One entry per record kind, each with its own empty so one empty section is not an empty page. */
  readonly sections: readonly {
    readonly id: string;
    readonly title: ReactNode;
    readonly kind: string;
    readonly empty: ReactNode;
    readonly rows: ReactNode;
  }[];
  readonly children?: ReactNode;
}
