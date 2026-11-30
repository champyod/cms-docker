'use client';

import * as React from 'react';
import * as TooltipPrimitive from '@radix-ui/react-tooltip';

import { cn } from '@/lib/utils';

function TooltipProvider({
  delayDuration = 0,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delayDuration={delayDuration}
      {...props}
    />
  );
}

function Tooltip({ ...props }: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  return (
    <TooltipProvider>
      <TooltipPrimitive.Root data-slot="tooltip" {...props} />
    </TooltipProvider>
  );
}

function TooltipTrigger({ ...props }: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />;
}

/**
 * The popup surface topic 19a decided (2026-11-30, option B): an outline panel on the panel's own
 * card surface, with the same 1px edge and 4px offset as a card, no arrow, opening below the trigger
 * and aligned to its left edge.
 *
 * WHY not the accent fill: the accent is the panel's action colour, so a popup painted in it competes
 * with the very control it describes. WHY no arrow: the box is aligned to the trigger instead of
 * chasing it, so it needs nothing to point with.
 */
function TooltipContent({
  className,
  sideOffset = 6,
  side = 'bottom',
  align = 'start',
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  const isEmpty = children === null || children === undefined;
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        side={side}
        align={align}
        className={cn(
          'bg-card text-foreground border border-border shadow-[var(--shadow-hard)] animate-in fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 z-50 w-fit origin-(--radix-tooltip-content-transform-origin) rounded-none px-3 py-1.5 text-xs text-balance min-h-11 flex items-center',
          className
        )}
        {...props}
      >
        {isEmpty ? 'No content available' : children}
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  );
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider };
