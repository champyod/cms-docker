'use client';

import { motion, useReducedMotion } from 'motion/react';

import { Card } from '@/components/core/Card';
import { InlineAlert } from '@/components/core/InlineAlert';
import type { DryRunResult } from '@/lib/api/contracts';
import type { Dictionary } from '@/lib/dictionary';

type StudioCopy = Dictionary['infrastructure']['services']['studio'];

interface DryRunPanelProps {
  readonly result: DryRunResult | null;
  readonly error: string | null;
  readonly copy: StudioCopy;
}

function ListBlock({
  title,
  items,
}: {
  readonly title: string;
  readonly items: readonly string[];
}): React.JSX.Element | null {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-col gap-1">
      <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
      <ul className="list-disc pl-4 text-sm text-foreground">
        {items.map((item, index) => <li key={`${index}:${item}`}>{item}</li>)}
      </ul>
    </div>
  );
}

export function DryRunPanel({ result, error, copy }: DryRunPanelProps): React.JSX.Element | null {
  const reduceMotion = useReducedMotion();
  if (error !== null) {
    return (
      <InlineAlert tone="destructive" title={copy.dryRunFailed}>
        {error}
      </InlineAlert>
    );
  }
  if (result === null) return null;
  return (
    <motion.div
      initial={reduceMotion === true ? { opacity: 1 } : { opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reduceMotion === true ? { duration: 0 } : { type: 'spring', stiffness: 320, damping: 30 }}
    >
      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-medium text-foreground">{copy.dryRunTitle}</h2>
          <span
            className={result.ok ? 'text-sm text-success' : 'text-sm text-destructive'}
            role="status"
          >
            {result.ok ? copy.ready : copy.blocked}
          </span>
        </div>
        <ListBlock title={copy.errors} items={result.errors} />
        <ListBlock title={copy.warnings} items={result.warnings} />
        <ListBlock title={copy.collisions} items={result.collisions.map((collision) => `${collision.kind}: ${collision.message}`)} />
        <ListBlock title={copy.changes} items={result.changes.map((change) => `${change.kind} ${change.area} ${change.key}: ${change.summary}`)} />
        {result.nginx.length > 0 && (
          <div className="flex flex-col gap-2">
            <h3 className="text-xs font-medium text-muted-foreground">{copy.nginx}</h3>
            {result.nginx.map((diff) => (
              <div key={diff.path} className="grid gap-2 md:grid-cols-2">
                <div className="rounded-lg border border-border p-2">
                  <p className="mb-1 font-mono text-xs text-muted-foreground">{diff.path} (before)</p>
                  <pre className="max-h-40 overflow-auto font-mono text-xs text-foreground">{diff.before ?? '—'}</pre>
                </div>
                <div className="rounded-lg border border-border p-2">
                  <p className="mb-1 font-mono text-xs text-muted-foreground">{diff.path} (after)</p>
                  <pre className="max-h-40 overflow-auto font-mono text-xs text-foreground">{diff.after ?? '—'}</pre>
                </div>
              </div>
            ))}
          </div>
        )}
        {result.ok && result.warnings.length === 0 && result.changes.length === 0 && result.nginx.length === 0 && (
          <p className="text-sm text-muted-foreground">{copy.noChanges}</p>
        )}
      </Card>
    </motion.div>
  );
}
