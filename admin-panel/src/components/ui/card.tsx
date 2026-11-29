import * as React from 'react';

import { cn } from '@/lib/utils';

// Why the surface lives here: this is the only place a card's base look is
// written, so a core wrapper adds product policy on top instead of restating it.
//
// Topic 15: a card is the container for one named block. Its edge is 1px of ink,
// it casts the same 4px hard offset a control does, every corner is square, and
// its fill is the ground, so in light the edge is the only thing separating it.
// The offset comes from `--shadow-hard` rather than a literal here, because the
// per-mode weight is topic 6's token and not this file's to decide.
const CARD_SURFACE =
  'border border-border bg-card text-card-foreground shadow-[var(--shadow-hard)]';

const Card = React.forwardRef<HTMLDivElement, React.ComponentProps<'div'>>(
  ({ className, children, ...props }, ref) => {
    const isEmpty = children === null || children === undefined;
    if (isEmpty) {
      return (
        <div ref={ref} data-slot="card" className={cn(CARD_SURFACE, 'p-6', className)} {...props}>
          <div className="text-sm text-muted-foreground text-center">No content available</div>
        </div>
      );
    }
    return (
      <div ref={ref} data-slot="card" className={cn(CARD_SURFACE, className)} {...props}>
        {children}
      </div>
    );
  }
);
Card.displayName = 'Card';

/**
 * The bar that names the block, separated from the body by one rule.
 *
 * Topic 15 puts the title inside the card and the body below it, so the title belongs to the block
 * rather than floating above a frame. What may sit at the far end is still open: topic 16 decides
 * where a block's actions, filters and counts go, and this bar only leaves room for them.
 */
function CardHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-header"
      className={cn(
        'flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-3 py-2',
        className
      )}
      {...props}
    />
  );
}

function CardTitle({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-title"
      className={cn('leading-none font-semibold', className)}
      {...props}
    />
  );
}

function CardDescription({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-description"
      className={cn('text-muted-foreground text-sm', className)}
      {...props}
    />
  );
}

function CardAction({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-action"
      className={cn('justify-self-end self-baseline', className)}
      {...props}
    />
  );
}

function CardContent({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-content" className={cn('p-3', className)} {...props} />;
}

function CardFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-footer"
      className={cn('flex items-center border-t border-border px-3 py-2', className)}
      {...props}
    />
  );
}

export { Card, CardHeader, CardFooter, CardTitle, CardAction, CardDescription, CardContent };
