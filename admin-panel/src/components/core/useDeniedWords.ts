'use client';

import { useDictionary } from '@/hooks/useDictionary';

/**
 * The one phrase a denial says.
 *
 * Topic 23d-copy (2026-12-01) decided it: "Behind the rope", because the rows are roped off rather than
 * gone, and because a denial must never explain the permission it enforces. Both denial components read
 * it from here, so a page cannot spell its own.
 */
export function useDeniedWords(): string {
  return useDictionary().states.behindTheRope;
}
