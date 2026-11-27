import type { ReactNode } from 'react';

export interface AttentionItem {
  readonly id: string;
  readonly value: ReactNode;
  readonly sentence: ReactNode;
  readonly detail?: ReactNode;
  readonly action?: ReactNode;
}

/** No status blob: the number and sentence already state the condition. */
export function AttentionList({
  title,
  items,
}: {
  readonly title: ReactNode;
  readonly items: readonly AttentionItem[];
}): React.JSX.Element | null {
  // An empty attention list is the good news, so it renders nothing.
  if (items.length === 0) return null;
  return (
    <section className="border-y-[3px] border-[var(--ink)]">
      <h2 className="px-1 pb-1 pt-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
        {title}
      </h2>
      <ul className="divide-y divide-[var(--border)]">
        {items.map((item) => (
          <li key={item.id} className="grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-2 px-1 py-2">
            <span className="text-xl font-medium tabular-nums text-foreground">{item.value}</span>
            <span className="min-w-0 text-sm font-normal text-foreground">
              {item.sentence}
              {item.detail !== undefined && (
                <span className="block text-xs font-normal text-muted-foreground">{item.detail}</span>
              )}
            </span>
            {item.action}
          </li>
        ))}
      </ul>
    </section>
  );
}
