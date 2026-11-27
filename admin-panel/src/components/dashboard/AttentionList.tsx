import type { ReactNode } from 'react';

export interface AttentionItem {
  readonly id: string;
  readonly tone: 'success' | 'warning' | 'destructive' | 'info';
  readonly sentence: ReactNode;
  /** The age or count that makes the sentence urgent, when one exists. */
  readonly detail?: ReactNode;
  readonly action?: ReactNode;
}

/** The fill per tone. The marker is the only status colour in the list. */
const TONE_MARK: Record<AttentionItem['tone'], string> = {
  success: 'bg-success',
  warning: 'bg-warning',
  destructive: 'bg-destructive',
  info: 'bg-info',
};

/**
 * What is waiting for the reader, one line each, with the control that clears it.
 *
 * Why this sits below the chart: everything here is a thing to do, and a reader who has just seen
 * whether the work is moving can decide which of these to take first. Above the chart it would be
 * read before the reader knows what it is asking about.
 *
 * Why a mark and not a badge: a badge carries a word, and the only word these lines need is the one
 * already in the sentence. The mark carries the severity so the sentence can stay plain.
 */
export function AttentionList({
  title,
  items,
}: {
  readonly title: ReactNode;
  readonly items: readonly AttentionItem[];
}): React.JSX.Element | null {
  // Why null: an empty attention list is the good news, and a box saying "nothing" spends the
  // reader's attention to report that none is needed.
  if (items.length === 0) return null;
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-bold uppercase tracking-wider text-muted-foreground">{title}</h2>
      <ul className="divide-y-[3px] divide-[var(--ink)] border-[3px] border-[var(--ink)] bg-card">
        {items.map((item) => (
          <li key={item.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
            <span
              aria-hidden="true"
              className={`h-2 w-2 shrink-0 ${TONE_MARK[item.tone]}`}
            />
            <span className="min-w-0 flex-1 text-sm font-normal text-foreground">{item.sentence}</span>
            {item.detail !== undefined && (
              <span className="whitespace-nowrap text-xs font-normal text-muted-foreground">
                {item.detail}
              </span>
            )}
            {item.action}
          </li>
        ))}
      </ul>
    </section>
  );
}
