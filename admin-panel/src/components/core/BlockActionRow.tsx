import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

/**
 * A block's own secondary actions, above the block.
 *
 * Topic 16b (2026-11-29) decided the action row sits directly above the block's card, aligned to the
 * card's right edge and outside the container, so the card stays content only and its bar stays the
 * block's name. This is the normalized home for every block that owns an action; a block that needs a
 * different placement is proposed again and recorded as a marked exception, never improvised here.
 *
 * WHY one component: an action row drawn per page is a second place for an action to live, which is
 * exactly how the card bar collected actions in the first place.
 */
export interface BlockActionRowProps {
  readonly children: ReactNode;
  readonly className?: string;
}

export function BlockActionRow({ children, className }: BlockActionRowProps): React.JSX.Element {
  return (
    <div data-block-action="" className={cn('flex flex-wrap items-center justify-end gap-2', className)}>
      {children}
    </div>
  );
}
