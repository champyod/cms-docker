import { CardBlock } from '@/components/core/CardBlock';
import { PageSurface } from '@/components/core/PageSurface';

import { surfaceProps, type BoardPageProps, type BoardSection } from '@/components/patterns/page-types';

/** One card: its header names the record kind, its body states the rows or the empty. */
function BoardSectionView({ section }: { readonly section: BoardSection }): React.JSX.Element {
  const body =
    'rows' in section ? (
      <div>{section.rows}</div>
    ) : (
      <div
        className="p-3 text-sm font-normal text-muted-foreground"
        data-section-empty={section.kind}
      >
        {section.empty}
      </div>
    );
  return (
    <CardBlock
      title={section.title}
      aside={
        <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{section.kind}</span>
      }
      flush
    >
      {body}
    </CardBlock>
  );
}

/** Board archetype: one card per record kind, each stating rows or its own empty. */
export function BoardPage({ sections, children, ...slots }: BoardPageProps): React.JSX.Element {
  return (
    <PageSurface {...surfaceProps(slots)}>
      <div className="space-y-4">
        {sections.map((section) => (
          <section key={section.id} aria-label={typeof section.title === 'string' ? section.title : undefined}>
            <BoardSectionView section={section} />
          </section>
        ))}
        {children}
      </div>
    </PageSurface>
  );
}
