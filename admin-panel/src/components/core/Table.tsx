import React from 'react';

import { EmptyState } from '@/components/core/EmptyState';
import { TableElement } from '@/components/ui/table';
import { cn } from '@/lib/utils';

interface TableProps extends React.TableHTMLAttributes<HTMLTableElement> {
  children: React.ReactNode;
  outerClassName?: string;
  mobileCards?: React.ReactNode;
  /**
   * What the table holds, read out before the rows.
   *
   * Why it is required for a list: a table that starts at a header row gives a screen reader no
   * statement of what it is looking at, and the caption is the only place that sentence belongs.
   */
  caption?: string;
}

// Why this container is here and not the adapter: the bordered card wrapper and
// the mobile-cards switch are list policy; the table elements come from the
// adapter, which owns their surfaces.
// Topic 6: a table is a block surface, so it carries the decided edge and the 4px hard offset,
// never a soft shadow. Topic 16 leaves callers free to strip the frame when a card already holds it.
const TABLE_FRAME = "w-full overflow-auto border border-border bg-card shadow-[var(--shadow-hard)]";
const CAPTION_CLASS = "px-3 py-2 text-left text-xs font-normal text-muted-foreground";
const MOBILE_CARD_STACK = "space-y-3 md:hidden";
const DESKTOP_HIDDEN_UNTIL_MD = "hidden md:block";

export const Table = React.forwardRef<HTMLTableElement, TableProps>(
  ({ className, children, outerClassName, mobileCards, caption, ...props }, ref) => {
    const isEmpty = children === null || children === undefined;
    if (isEmpty) {
      return <EmptyState title="No data available" description="Table has no rows to display" />;
    }
    const table = (
      <TableElement ref={ref} className={className} {...props}>
        {caption !== undefined && <caption className={CAPTION_CLASS}>{caption}</caption>}
        {children}
      </TableElement>
    );
    if (mobileCards) {
      return (
        <>
          <div className={MOBILE_CARD_STACK}>{mobileCards}</div>
          <div className={cn(TABLE_FRAME, DESKTOP_HIDDEN_UNTIL_MD, outerClassName)}>{table}</div>
        </>
      );
    }
    return <div className={cn(TABLE_FRAME, outerClassName)}>{table}</div>;
  }
);
Table.displayName = "Table";

export {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
