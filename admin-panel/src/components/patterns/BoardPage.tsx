import type { ReactNode } from 'react';

import { PageSurface } from '@/components/core/PageSurface';

import { surfaceProps, type BoardPageProps, type BoardSection } from '@/components/patterns/page-types';

/** One framed section: its rows, or the words that stand in for them. */
function BoardSectionBody({ section }: { readonly section: BoardSection }): React.JSX.Element {
  if ('rows' in section) {
    return <div className="border-[3px] border-[var(--ink)] bg-card">{section.rows}</div>;
  }
  return (
    <div
      className="border-[3px] border-[var(--ink)] bg-card p-3 text-sm font-normal text-muted-foreground"
      data-section-empty={section.kind}
    >
      {section.empty}
    </div>
  );
}

/** Board archetype: one framed section per record kind, each stating rows or its own empty. */
export function BoardPage({ sections, children, ...slots }: BoardPageProps): React.JSX.Element {
  return (
    <PageSurface {...surfaceProps(slots)}>
      <div className="space-y-4">
        {sections.map((section) => (
          <section key={section.id} aria-label={typeof section.title === 'string' ? section.title : undefined}>
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-lg font-medium text-foreground">{section.title}</h3>
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{section.kind}</span>
            </div>
            <BoardSectionBody section={section} />
          </section>
        ))}
        {children}
      </div>
    </PageSurface>
  );
}
