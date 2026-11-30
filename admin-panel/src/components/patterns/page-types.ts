import type { ReactNode } from 'react';

import type { CountRow } from '@/components/core/CountsTable';
import type { SurfaceStatus } from '@/components/core/SurfaceState';
import type { BreadcrumbItem, RouteTab } from '@/lib/navigation/types';

/** Header slots every archetype shares; `children` is added per archetype. */
export interface PageSlots {
  readonly breadcrumbs?: readonly BreadcrumbItem[];
  readonly title?: ReactNode;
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
  actions?: ReactNode;
} {
  return {
    breadcrumbs: slots.breadcrumbs ?? [],
    title: slots.title,
    actions: slots.actions,
  };
}

export type DashboardPageProps = Omit<PageSlots, 'children'> &
  (
    | {
        /** Digest pages lead with one verdict before their reference counts. */
        readonly state: ReactNode;
        readonly children?: ReactNode;
      }
    | {
        /** Workbench pages carry their whole layout as children, so the frame adds no second one. */
        readonly state?: never;
        readonly children: ReactNode;
      }
  ) & {
    /** What is happening now, drawn: the page's subject, not a decoration beside the counts. */
    readonly chart?: ReactNode;
    /** The counts this page read, rendered as the urgency-sorted table (topic 16a). */
    readonly counts?: readonly CountRow[];
    /** The block name above those counts; a literal here would ship an English-only bar. */
    readonly countsTitle?: string;
    readonly locale?: string;
  };

/**
 * A list either hands the archetype its rows and the words for its empty, or hands it a list
 * component that owns both. `listOwnsEmpty` is the flag that says which, because an emptiness
 * computed from a row count is a plain boolean and cannot discriminate a union.
 */
export type ListPageProps = PageSlots & {
  readonly controls?: ReactNode;
  /** How many match against the whole set, rendered beside the controls and never in the table. */
  readonly count?: ReactNode;
  /** True when nothing matches; the archetype then renders `emptyState` instead of `children`. */
  readonly isEmpty?: boolean;
} & (
  | {
      /** The list component below states its own empty, so the frame must keep rendering it: an
       * empty list that hides its own toolbar takes away the control that clears the filter. */
      readonly listOwnsEmpty: true;
      readonly emptyState?: never;
    }
  | {
      readonly listOwnsEmpty?: false;
      /** Required: a list with no stated empty reads exactly like a broken one. */
      readonly emptyState: ReactNode;
    }
);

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

/**
 * A settings page either supplies its groups — each stating a scope, because a reader who cannot
 * tell what they are changing cannot use the page safely — or hands in a body that already draws
 * its own groups and scopes. Exactly one of the two, so a page cannot omit both.
 */
export type SettingsPageProps = Omit<PageSlots, 'children'> & {
  readonly children?: ReactNode;
} & (
  | {
      readonly groups: readonly {
        readonly id: string;
        readonly title: ReactNode;
        readonly scope: ReactNode;
        readonly children: ReactNode;
      }[];
      readonly bodyOwnsSurface?: never;
    }
  | {
      /** The body draws its own groups, tabs and scopes, so the frame adds only the header. */
      readonly bodyOwnsSurface: true;
      readonly groups?: never;
      readonly children: ReactNode;
    }
);

/**
 * A section carries its rows or its empty, never both: a section that renders an empty under real
 * rows asserts a fact that is not true, and one that renders rows under an empty says the opposite.
 */
export type BoardSection = {
  readonly id: string;
  readonly title: ReactNode;
  /** What kind of record this section holds, shown beside its title. */
  readonly kind: string;
} & (
  | { readonly rows: ReactNode; readonly empty?: never }
  | { readonly empty: ReactNode; readonly rows?: never }
);

export interface BoardPageProps extends Omit<PageSlots, 'children'> {
  /** One entry per record kind, in reading order. */
  readonly sections: readonly BoardSection[];
  readonly children?: ReactNode;
}
