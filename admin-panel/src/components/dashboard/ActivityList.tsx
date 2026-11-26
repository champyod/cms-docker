import { EmptyState } from '@/components/core/EmptyState';
import { FileCode } from 'lucide-react';

export interface ActivityItem {
  readonly id: number;
  /** A whole sentence built by the caller, so word order follows the reader's language. */
  readonly sentence: string;
  readonly at: string;
}

/** What changed, most recent first. Carries no status colour: a record of the past is not a state. */
export function ActivityList({
  title,
  items,
  empty,
}: {
  readonly title: string;
  readonly items: readonly ActivityItem[];
  readonly empty: string;
}): React.JSX.Element {
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-medium text-foreground">{title}</h2>
      <div className="border-[3px] border-[var(--ink)] bg-card">
        {items.length > 0 ? (
          <ul className="divide-y-[3px] divide-[var(--ink)]">
            {items.map((item) => (
              <li key={item.id} className="flex flex-wrap items-baseline justify-between gap-2 px-3 py-2">
                <span className="min-w-0 text-sm font-normal text-foreground">{item.sentence}</span>
                <span className="whitespace-nowrap text-xs font-normal text-muted-foreground">{item.at}</span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="p-3">
            <EmptyState icon={FileCode} title={empty} />
          </div>
        )}
      </div>
    </section>
  );
}
