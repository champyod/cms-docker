import type { ReactNode } from 'react';

/**
 * A whole page the reader may not see.
 *
 * Topic 23d-page (2026-12-01) decided it: one veiled ground over the page with the skeleton of the real
 * layout ghosting through, so the reader sees the shape of what is withheld instead of a blank screen, and
 * a rubber stamp pressed on it — turned a few degrees, double ruled, on the panel's 4px hard offset, which
 * is the only off-grid element in the panel and the reason it reads as a stamp rather than a label.
 *
 * WHY two components: a denied block keeps its own frame and redacted rows (DeniedSurface); a denied page
 * has no rows to redact, so it veils the shape it already has.
 */
export interface DeniedPageProps {
  /** The page's own content, drawn as a skeleton: the shape the veil covers. */
  readonly children: ReactNode;
  /** The word on the stamp. The caller supplies it, because the wording is its own decision. */
  readonly label: string;
}

export function DeniedPage({ children, label }: DeniedPageProps): React.JSX.Element {
  return (
    <section data-denied-page="" className="relative">
      {children}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 flex items-center justify-center"
        style={{ backgroundColor: 'color-mix(in srgb, var(--background) 72%, transparent)' }}
      >
        <div className="-rotate-6 border-2 border-primary bg-card px-6 py-3" style={{ boxShadow: '4px 4px 0 var(--primary)' }}>
          <div className="border border-primary px-4 py-1">
            {/* The stamp's rank: the owner chose 24px bold in the 23d-page render, and the ladder's nearest
                step is 25px (text-xl). Bold at this size is a sanctioned exception in DESIGN-GATES §2b. */}
            <span className="text-xl font-bold uppercase tracking-[0.24em] text-primary">{label}</span>
          </div>
        </div>
      </div>
    </section>
  );
}
