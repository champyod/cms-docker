import type { ReactNode } from 'react';

/**
 * A whole page the reader may not read (DESIGN.md row 23d-page).
 *
 * The page keeps the shape it would have had, drawn faintly under one veiled ground at 72 per cent,
 * with a rubber stamp pressed on it: turned six degrees, double ruled, on the 4px hard offset.
 */
export interface DeniedPageProps {
  readonly children: ReactNode;
  readonly label: string;
}

export function DeniedPage({ children, label }: DeniedPageProps): React.JSX.Element {
  return (
    <section data-denied-page="" className="denied-page">
      {children}
      <div aria-hidden="true" className="denied-page-veil">
        <div className="denied-page-stamp">
          <span className="denied-page-stamp-inner">{label}</span>
        </div>
      </div>
    </section>
  );
}
