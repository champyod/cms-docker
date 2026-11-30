import type { ReactNode } from 'react';

/**
 * A record's destructive action, at the end of the record.
 *
 * Topic 20a (2026-11-30) decided it: the daily verbs sit in the record header, and the one action that
 * removes the record sits in its own framed strip at the end, stating what it removes and that it
 * cannot be undone. Topic 20 put it here by taking mutating actions out of the list row.
 *
 * WHY one component: the strip is the last thing a reader meets in a record, so it must look the same
 * in every record, and a per-record copy would put a delete button beside an edit button again.
 */
export interface RecordDangerZoneProps {
  /** The action's own name, e.g. "Delete this contest". */
  readonly title: ReactNode;
  /** What it removes, and whether it can be undone. */
  readonly description: ReactNode;
  /** The control itself, so each record keeps its own confirmation flow. */
  readonly action: ReactNode;
}

export function RecordDangerZone({ title, description, action }: RecordDangerZoneProps): React.JSX.Element {
  return (
    <section data-danger-zone="" className="mt-6 border border-destructive px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium text-foreground">{title}</p>
          <p className="text-xs text-muted-foreground">{description}</p>
        </div>
        {action}
      </div>
    </section>
  );
}
