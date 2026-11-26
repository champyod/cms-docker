import { PageSurface } from '@/components/core/PageSurface';

import { surfaceProps, type DetailPageProps } from '@/components/patterns/page-types';

/**
 * The detail archetype: the record's state, its facts as a definition list, then its sections.
 *
 * WHY the fact strip is a `<dl>`: a reader using a screen reader hears "label, value" as a pair,
 * and a page that draws the same thing in divs gets no such pairing. It is also the difference
 * between a fact that a later gate can find and a fact that only looks like one.
 */
export function DetailPage({
  facts,
  status,
  sections,
  children,
  ...slots
}: DetailPageProps): React.JSX.Element {
  return (
    <PageSurface {...surfaceProps(slots)}>
      <div className="space-y-4">
        {status}
        {facts.length > 0 && (
          <dl className="grid gap-x-4 gap-y-2 border-[3px] border-[var(--ink)] bg-card p-3 sm:grid-cols-2 xl:grid-cols-3">
            {facts.map((fact, at) => (
              <div key={at} className="min-w-0">
                <dt className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{fact.label}</dt>
                <dd className="truncate text-base font-medium text-foreground">{fact.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {sections}
        {children}
      </div>
    </PageSurface>
  );
}
