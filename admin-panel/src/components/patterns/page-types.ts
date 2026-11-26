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

/**
 * A list either hands the archetype its rows and lets it state the empty, or hands it a list
 * component that owns its own toolbar and empty. The union makes the second shape unable to
 * claim an emptiness it does not render.
 */
type ListContent = PageSlots & {
  readonly controls?: ReactNode;
  readonly count?: ReactNode;
} & (
  | {
      readonly isEmpty: true;
      /** Required whenever the list is empty: an empty with no words reads like a failure. */
      readonly emptyState: ReactNode;
    }
  | {
      readonly isEmpty?: false;
      /** Omitted only when the list component below states its own empty. */
      readonly emptyState?: ReactNode;
    }
);

export type ListPageProps = ListContent;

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
