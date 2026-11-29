import { Lock } from 'lucide-react';

import { Card } from '@/components/core/Card';
import { interpolate } from '@/lib/interpolate';

interface LockedSectionProps {
  readonly title: string;
  readonly body: string;
  readonly missing: readonly string[];
}

/**
 * A section the reader may not read: the heading stays in place, no data mounts,
 * and the missing key is named.
 *
 * WHY not hide it: a silently absent section leaves the reader unable to tell a
 * permission gap from an empty page, and one locked card is one rule for every
 * surface instead of a per-page conditional.
 */
export function LockedSection({ title, body, missing }: LockedSectionProps): React.JSX.Element {
  return (
    <Card>
      <div className="flex items-center gap-2">
        <Lock aria-hidden className="h-4 w-4 text-muted-foreground" />
        <h2 className="text-lg font-semibold">{title}</h2>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        {interpolate(body, { permission: missing.join(', ') })}
      </p>
    </Card>
  );
}
