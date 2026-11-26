import { DetailSurface } from '@/components/core/DetailSurface';

import { surfaceProps, type DetailPageProps } from '@/components/patterns/page-types';

/**
 * The detail archetype: one record's surface — header, tabs, facts, then the record's own sections.
 *
 * WHY it composes `DetailSurface` instead of drawing a second header: the panel already has one
 * detail shell, and that shell owns the tab strip, the status gate and the max width. A second
 * header would be a second set of rules about where a record's name goes, which is the duplication
 * the archetypes exist to remove. This archetype adds only what the shell does not have — a facts
 * strip stated as a definition list, so a reader using a screen reader hears each label with its
 * value instead of two loose strings.
 */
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
          {facts.map((fact, at) => (
            <div key={at} className="min-w-0">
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
