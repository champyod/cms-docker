import type { ReactNode } from 'react';

import type { SurfaceStatus } from '@/components/core/SurfaceState';
import type { StatCardProps } from '@/components/patterns/StatGrid';
import type { BreadcrumbItem, RouteTab } from '@/lib/navigation/types';

/**
 * The slots every archetype shares.
 *
 * A page supplies facts through these and nothing else: the layout owns the heading levels, the
 * card, the spacing between sections and the order they appear in. A page that draws its own
 * heading or imports Card is a page that will disagree with the next one about what a section
 * title is, which is the disagreement the archetypes exist to remove.
 */
export interface PageSlots {
  readonly breadcrumbs?: readonly BreadcrumbItem[];
  /** The page's own name. Omitted when the archetype is the route's only surface, or when a module
   * group above already renders it. */
  readonly title?: ReactNode;
  readonly description?: ReactNode;
  readonly actions?: ReactNode;
  /** False when a module shell above already renders the page header. */
  readonly ownsHeader?: boolean;
  readonly children: ReactNode;
}

/** The header slots alone: `surfaceProps` never sees the page's body. */
export type PageHeaderSlots = Omit<PageSlots, 'children'>;

/** The four header slots PageSurface takes, so the mapping lives in one place. */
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
  /**
   * The system's state, above every metric. Required here and optional elsewhere: a dashboard that
   * leads with numbers has stopped being a dashboard.
   */
  readonly state: ReactNode;
  /** The headline numbers, structured rather than free markup so two dashboards agree about what
   * a metric is. */
  readonly totals?: readonly StatCardProps[];
  /** Passed to the counts so they are grouped in the reader's language. */
  readonly locale?: string;
  /** Anything below the counts. Optional: a dashboard whose body is its state and its totals has
   * nothing left to add, and requiring a child would make the caller pass an empty wrapper. */
  readonly children?: ReactNode;
}

export interface ListPageProps extends PageSlots {
  /**
   * The controls that narrow the list: search, filters, sort. A slot of their own so the layout,
   * not the page, decides where they sit at each breakpoint.
   */
  readonly controls?: ReactNode;
  /** How many records match, against the whole set. Rendered beside the controls, never inside the
   * table, so a filtered view cannot pretend to be the whole list. */
  readonly count?: ReactNode;
  /** What the reader sees when the list is empty or the read failed. Required: a list with no
   * stated empty is a list a reader cannot tell apart from a broken one. */
  readonly emptyState: ReactNode;
  /** True when there are no records to show. The archetype then renders `emptyState` in place of
   * `children`, so a page never has to decide for itself whether an empty table is a state. */
  readonly isEmpty?: boolean;
}

export interface DetailPageProps extends PageSlots {
  /**
   * The record's identity, as label/value pairs. Structured rather than free markup: a fact strip
   * that is a `<dl>` is machine-readable and reads correctly to a screen reader, and a page that
   * draws its own divs gets neither.
   */
  readonly facts: readonly { readonly label: ReactNode; readonly value: ReactNode }[];
  /** The record's own state. Passed to the shell, which decides whether it blocks the body. */
  readonly status?: SurfaceStatus;
  /** The record's tabs. Omitted only where the record has no sub-surface. */
  readonly tabs?: readonly RouteTab[];
  /** Tabs or sections of the record's surface. */
  readonly sections?: ReactNode;
}

export interface SettingsPageProps extends Omit<PageSlots, 'children'> {
  /**
   * The groups of settings. Each must state the scope it applies to, because a settings page whose
   * groups do not say whether they are global or per-contest cannot be used safely.
   */
  readonly groups: readonly {
    readonly title: ReactNode;
    readonly scope: ReactNode;
    readonly children: ReactNode;
  }[];
  /** Anything below the groups. Optional here: a settings page's body *is* its groups, so requiring
   * a child would make every caller pass an empty wrapper just to satisfy the type. */
  readonly children?: ReactNode;
}

export interface BoardPageProps extends Omit<PageSlots, 'children'> {
  /**
   * The sections of the board, in reading order. A board exists where one page carries several
   * kinds of record, so each section names its kind and carries its own empty meaning: one section
   * being empty must not read as the whole board being empty.
   */
  readonly sections: readonly {
    readonly title: ReactNode;
    readonly kind: string;
    readonly empty: ReactNode;
    readonly rows: ReactNode;
  }[];
  /** Anything below the sections. Optional: a board's body *is* its sections. */
  readonly children?: ReactNode;
}
