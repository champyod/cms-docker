import type { ReactNode } from 'react';

export interface AttentionItem {
  readonly id: string;
  readonly value: ReactNode;
  readonly sentence: ReactNode;
  readonly detail?: ReactNode;
  readonly action?: ReactNode;
}

export interface AttentionGroup {
  readonly id: string;
  readonly label: ReactNode;
  readonly items: readonly AttentionItem[];
}

function AttentionRow({ item }: { readonly item: AttentionItem }): React.JSX.Element {
  return (
    <li className="grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-2 px-1 py-2">
      <span className="text-xl font-medium tabular-nums text-foreground">{item.value}</span>
      <span className="min-w-0 text-sm font-normal text-foreground">
        {item.sentence}
        {item.detail !== undefined && (
          <span className="block text-xs font-normal text-muted-foreground">{item.detail}</span>
        )}
      </span>
      {item.action}
    </li>
  );
}

function AttentionGroupSection({ group }: { readonly group: AttentionGroup }): React.JSX.Element {
  return (
    <div className="px-1 pb-2 last:pb-0">
      <h3 className="border-b border-[var(--border)] pt-2 text-xs font-bold uppercase tracking-wider text-foreground">
        {group.label}
      </h3>
      <ul className="divide-y divide-[var(--border)]">
        {group.items.map((item) => (
          <AttentionRow key={item.id} item={item} />
        ))}
      </ul>
    </div>
  );
}

/** No status blob: the number and sentence already state the condition. */
export function AttentionList({
  title,
  groups,
}: {
  readonly title: ReactNode;
  readonly groups: readonly AttentionGroup[];
}): React.JSX.Element | null {
  const visible = groups.filter((group) => group.items.length > 0);
  // An empty attention list is the good news, so it renders nothing.
  if (visible.length === 0) return null;
  return (
    <section className="border-y-[3px] border-[var(--ink)]">
      <h2 className="px-1 pb-1 pt-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
        {title}
      </h2>
      {visible.map((group) => (
        <AttentionGroupSection key={group.id} group={group} />
      ))}
    </section>
  );
}
