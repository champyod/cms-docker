import * as React from 'react';

import { cn } from '@/lib/utils';

function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="skeleton"
      role="status"
      aria-busy="true"
      aria-label="Loading"
      // Topic 23b-t (2026-12-01): the placeholder is a shimmer sweep, not a pulse. The sweep and its
      // reduced-motion collapse live in the stylesheet, so every skeleton in the panel draws the same way.
      className={cn('bg-accent skeleton-shimmer rounded-none', className)}
      {...props}
    />
  );
}

export { Skeleton };
