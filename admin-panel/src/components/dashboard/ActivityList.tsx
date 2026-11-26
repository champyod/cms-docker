import { EmptyState } from '@/components/core/EmptyState';
import { FileCode } from 'lucide-react';

export interface ActivityItem {
  readonly id: number;
  /** The whole sentence, already built from the dictionary so word order follows the language. */
  readonly sentence: string;
  readonly at: string;
}

/**
 * What changed on the system, most recent first.
 *
 * WHY the sentence arrives built: concatenating "user + submitted to + task" in JSX fixes English
 * word order for every language the panel ships. The page holds the dictionary, so the page builds
 * the sentence and this list only lays it out.
 *
 * Nothing here carries a status colour. An activity row is a record of something that already
 * happened, so tinting the actor or the task taught colour as decoration on a page where the only
 * colour that means anything is the service state above it.
 */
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
