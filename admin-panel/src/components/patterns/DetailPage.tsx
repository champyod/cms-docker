import { DetailSurface } from '@/components/core/DetailSurface';
import { FactsBand } from '@/components/core/PageBand';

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
        <div className="mb-4">
          <FactsBand facts={facts} />
        </div>
      )}
      {sections}
      {children}
    </DetailSurface>
  );
}
