'use client';

import { useEffect } from 'react';

import { Button } from '@/components/core/Button';
import { DeniedPage } from '@/components/core/DeniedPage';
import { Skeleton } from '@/components/core/Skeleton';
import { useDeniedWords } from '@/components/core/useDeniedWords';
import { RouteDeniedError } from '@/lib/navigation/route-denied';

/**
 * What a withheld route renders.
 *
 * Topic 23d-where (2026-12-01, C) decided the panel reveals a denial rather than concealing it as a 404:
 * the route keeps the shape it would have had, drawn as a skeleton, under the veil with the stamp. Every
 * other error still reaches the panel's normal failure surface, because a crash is not a denial.
 *
 * WHY no PageSurface and no heading element: a route boundary has no route id, so it has no breadcrumb
 * trail to build, and the shared surface exists to carry one. The title is stated as text at the surface's
 * own title size instead, which is why this one file is exempt from the two trail rules by construction.
 */
function BoundaryTitle({ children }: { readonly children: string }): React.JSX.Element {
  return <p className="text-2xl tracking-tight text-foreground">{children}</p>;
}

export default function AuthenticatedError({ error, reset }: { readonly error: Error & { digest?: string }; readonly reset: () => void }): React.JSX.Element {
  const words = useDeniedWords();
  const denied = error instanceof RouteDeniedError;

  useEffect(() => {
    if (denied) return;
    // The panel's own failure reporting: a real error must not look like a denial.
    console.error(error);
  }, [denied, error]);

  if (!denied) {
    return (
      <div className="space-y-3 p-4">
        <BoundaryTitle>Something went wrong</BoundaryTitle>
        <p className="text-sm text-muted-foreground">The page could not be read. Nothing was changed.</p>
        {/* The panel's own control, not a raw button: the error boundary is still the panel. */}
        <Button variant="secondary" onClick={reset}>Try again</Button>
      </div>
    );
  }

  return (
    <DeniedPage label={words}>
      <div className="space-y-3 p-4">
        <BoundaryTitle>Withheld</BoundaryTitle>
        <div className="h-8 border-b border-border" />
        <div className="h-10 border-y border-border bg-secondary/40" />
        <div className="space-y-2 border border-border bg-card p-3">
          {[0, 1, 2, 3].map((row) => (
            <div key={row} className="flex items-center gap-4">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-4 w-16" />
            </div>
          ))}
        </div>
      </div>
    </DeniedPage>
  );
}
