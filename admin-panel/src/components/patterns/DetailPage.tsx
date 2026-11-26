import { DetailSurface } from '@/components/core/DetailSurface';

import { surfaceProps, type DetailPageProps } from '@/components/patterns/page-types';

/** Record detail archetype: the shared detail shell plus an identity strip. */
export function DetailPage({
  facts,
  status,
  sections,
  tabs,
  children,
  ...slots
}: DetailPageProps): React.JSX.Element {
  return (
    <DetailSurface {...surfaceProps(slots)} tabs={tabs ?? []} status={status}>
      {facts.length > 0 && (
        <dl className="mb-4 grid gap-x-4 gap-y-2 border-[3px] border-[var(--ink)] bg-card p-3 sm:grid-cols-2 xl:grid-cols-3">
          {facts.map((fact) => (
            <div key={fact.id} className="min-w-0">
              <dt className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{fact.label}</dt>
              {/* break-words, not truncate: a fact strip that hides its value defeats the strip. */}
              <dd className="break-words text-base font-medium text-foreground">{fact.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {sections}
      {children}
    </DetailSurface>
  );
}
