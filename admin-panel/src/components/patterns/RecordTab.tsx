import type { ReactNode } from 'react';

/** A record tab body. Draws no frame: its record already drew the header and the tabs. */
export function RecordTab({
  children,
  footnote,
}: {
  readonly children: ReactNode;
  /** Provenance or a caveat that applies to the whole tab. Never a repeated title. */
  readonly footnote?: ReactNode;
}): React.JSX.Element {
  return (
    <div className="space-y-4">
      {children}
      {footnote !== undefined && (
        <p className="text-xs font-normal text-muted-foreground">{footnote}</p>
      )}
    </div>
  );
}

/**
 * A titled block inside a tab: heading, body, optional aside.
 *
 * The heading is `<h3>` on purpose. The record owns `<h1>`, the tab owns `<h2>` — asserted by the
 * tab strip's own label — so a block inside a tab is the third level. Getting this wrong once makes
 * a screen-reader outline that reports three levels for two ideas.
 */
export function RecordTabSection({
  title,
  aside,
  children,
}: {
  readonly title: ReactNode;
  /** Controls or a count for this block, aligned with the title. */
  readonly aside?: ReactNode;
  readonly children: ReactNode;
}): React.JSX.Element {
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-lg font-medium text-foreground">{title}</h3>
        {aside}
      </div>
      <div className="border-[3px] border-[var(--ink)] bg-card p-3">{children}</div>
    </section>
  );
}
