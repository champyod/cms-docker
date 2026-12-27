'use client';

import { useDictionary } from '@/hooks/useDictionary';

/**
 * The one phrase a denial says (DESIGN.md row 23d-copy).
 *
 * A denial must never explain the permission it enforces, so both denial surfaces read the words
 * from the dictionary instead of spelling their own.
 */
export function useDeniedWords(): string {
  return useDictionary().states.behindTheRope;
}
