'use client';

import { DeniedSurface } from '@/components/core/DeniedSurface';
import { useDeniedWords } from '@/components/core/useDeniedWords';

/**
 * A section the reader may not read (DESIGN.md rows 23d and 31).
 *
 * The section keeps its frame, title and table header, draws three redacted rows under the keyhole
 * mark, and states the stamp word once. It never names a permission or the missing key.
 */
interface LockedSectionProps {
  readonly title: string;
  readonly headers?: readonly string[];
  readonly aside?: string;
}

export function LockedSection({ title, headers = [], aside }: LockedSectionProps): React.JSX.Element {
  const label = useDeniedWords();
  return <DeniedSurface title={title} headers={headers} label={label} aside={aside} />;
}
