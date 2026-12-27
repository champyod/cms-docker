'use client';

import { useEffect, useState } from 'react';

import { useDictionary } from '@/hooks/useDictionary';
import { sseHub, type HubStatus } from '@/lib/live/sseHub';

/**
 * The global Hot-Swap Reconnecting Banner (DESIGN.md row 41).
 *
 * A 32px strip below the authenticated header in normal flow. It is shown only while the SSE hub
 * reports reconnecting, takes no focus, has no action and no animation, and never touches drafts:
 * it sits outside every page form, and the hub keeps the Last-Event-ID for catch-up.
 */
export function ReconnectingBanner(): React.JSX.Element | null {
  const dict = useDictionary();
  const [status, setStatus] = useState<HubStatus>(() => sseHub.getStatus());

  useEffect(() => {
    const update = (next: HubStatus): void => setStatus(next);
    update(sseHub.getStatus());
    return sseHub.subscribeStatus(update);
  }, []);

  if (status !== 'reconnecting') return null;

  return (
    <div
      data-reconnecting-banner=""
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className="flex min-h-8 shrink-0 items-center gap-2 border-b border-border bg-card px-4 py-1"
    >
      <span className="inline-flex items-center gap-2 border border-warning px-2 py-1 text-xs font-semibold text-warning">
        <span aria-hidden="true" className="size-2 bg-warning" />
        {dict.live.reconnecting}
      </span>
    </div>
  );
}
