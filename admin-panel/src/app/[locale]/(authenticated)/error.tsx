'use client';

import { DeniedPage } from '@/components/core/DeniedPage';
import { RecordTabError } from '@/components/shared/RecordTabError';
import { useDeniedWords } from '@/components/core/useDeniedWords';
import { useDictionary } from '@/hooks/useDictionary';
import { isRouteDenied } from '@/lib/navigation/route-denied';

/**
 * The authenticated shell's error boundary. A withheld route keeps the shape it would have had
 * under the veil and stamp (row 23d-where); every other error reaches the normal failure surface.
 */
export default function AuthenticatedError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}): React.JSX.Element {
  const words = useDeniedWords();
  const dict = useDictionary();
  if (!isRouteDenied(error)) {
    return <RecordTabError title={dict.states.error.generic} reset={reset} />;
  }
  return (
    <DeniedPage label={words}>
      <div className="flex flex-col gap-3 p-4">
        <p className="text-2xl font-semibold text-foreground">{dict.states.error.generic}</p>
        <div className="h-8 border-b border-border" />
        <div className="h-10 border-y border-border bg-secondary" />
        <div className="flex flex-col gap-2 border border-border bg-card p-3">
          {[0, 1, 2, 3].map((row) => (
            <div key={row} className="flex items-center gap-4">
              <div className="skeleton-shimmer h-4 w-40" />
              <div className="skeleton-shimmer h-4 w-32" />
              <div className="skeleton-shimmer h-4 w-16" />
            </div>
          ))}
        </div>
      </div>
    </DeniedPage>
  );
}
