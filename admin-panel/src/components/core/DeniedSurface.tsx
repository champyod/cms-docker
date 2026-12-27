import type { ReactNode } from 'react';

/**
 * A block the reader may not read (DESIGN.md rows 23d and 31).
 *
 * The block keeps its frame, its title and its table header. Three rows are drawn as redacted ink
 * bars with a keyhole mark over them, and one stamp word is stated once. Nothing explains the
 * permission, because that is a developer's note rather than the reader's information.
 */
export interface DeniedSurfaceProps {
  readonly title: ReactNode;
  readonly headers: readonly string[];
  /** The stamp phrase, supplied by the caller from the dictionary so the words stay decided once. */
  readonly label: string;
  readonly aside?: ReactNode;
  readonly rows?: number;
}

const REDACTION_CLASSES = ['denied-bar-1', 'denied-bar-2', 'denied-bar-3'] as const;

function KeyholeMark(): React.JSX.Element {
  return (
    <span aria-hidden="true" className="denied-keyhole">
      <span className="denied-keyhole-ring" />
      <span className="denied-keyhole-slot" />
    </span>
  );
}

function RedactedRows({ columns, rows }: { readonly columns: number; readonly rows: number }): React.JSX.Element {
  const cellCount = Math.max(1, columns);
  return (
    <>
      {Array.from({ length: rows }).map((_, rowIndex) => (
        <div key={rowIndex} className="denied-row" aria-hidden="true">
          {Array.from({ length: cellCount }).map((__, columnIndex) => (
            <span key={columnIndex} className="denied-cell">
              <span
                className={`denied-bar ${REDACTION_CLASSES[columnIndex % REDACTION_CLASSES.length]}`}
              />
            </span>
          ))}
        </div>
      ))}
    </>
  );
}

export function DeniedSurface({
  title,
  headers,
  label,
  aside,
  rows = 3,
}: DeniedSurfaceProps): React.JSX.Element {
  const rowCount = Math.max(1, Math.min(rows, REDACTION_CLASSES.length));
  return (
    <section data-denied-surface="" className="denied-surface">
      <div className="denied-surface-head">
        <h2 className="denied-surface-title">{title}</h2>
        {aside !== undefined && <span className="denied-surface-aside">{aside}</span>}
      </div>
      <div className="denied-rows-wrap">
        <div className="denied-table" role="presentation">
          {headers.length > 0 && (
            <div className="denied-row denied-row-head">
              {headers.map((header, index) => (
                <span key={index} className="denied-cell">{header}</span>
              ))}
            </div>
          )}
          <RedactedRows columns={Math.max(1, headers.length)} rows={rowCount} />
        </div>
        <div className="denied-overlay">
          <KeyholeMark />
          <span className="denied-stamp">{label}</span>
        </div>
      </div>
    </section>
  );
}
