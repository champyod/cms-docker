import type { ReactNode } from 'react';
import { CheckCircle2, ExternalLink } from 'lucide-react';

/**
 * The identity cell every record list shares: the name, with its id beneath as reference.
 *
 * Topic 17 (2026-11-27) decided the name is the row's identity and the id sits beneath it as a
 * reference, never as an id column first. Topic 7 fixed the row at 32px, and two lines do not fit, so
 * the owner amended row 7 on 2026-11-29 from the identity comparison (option I1): an identity row is
 * 40px, and the two lines are what buys it.
 *
 * WHY one component: each list had grown its own first column, some of them an id column first. One
 * cell is one height, one reference style and one place a list can put its own leading marker.
 */
export interface RecordIdentityCellProps {
  /** The human name; it is the row's identity, so it is the first thing read. */
  readonly name: string;
  /** The reference the database and the URL use, e.g. #34. Not the name, and never first. */
  readonly reference: string;
  /** Opens the record. Omitted on a list whose row is not clickable. */
  readonly onOpen?: () => void;
  /** The record is the deployed or otherwise active one. */
  readonly active?: boolean;
  /** A marker that belongs to the row's first line, such as a diagnostics icon. */
  readonly leading?: ReactNode;
  /** Marks the name as the row's primary activation target for the keyboard shortcut layer. */
  readonly primary?: boolean;
}

export function RecordIdentityCell({
  name,
  reference,
  onOpen,
  active = false,
  leading,
  primary = false,
}: RecordIdentityCellProps): React.JSX.Element {
  const nameLine =
    onOpen === undefined ? (
      <span className="truncate text-left font-medium text-foreground" title={name}>
        {name}
      </span>
    ) : (
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onOpen();
        }}
        className="flex min-w-0 items-center gap-2 truncate text-left font-medium text-foreground transition-colors hover:underline"
        title={name}
        data-shortcut-primary={primary ? '' : undefined}
      >
        {name}
        <ExternalLink className="h-3 w-3 shrink-0 opacity-50" aria-hidden />
      </button>
    );

  return (
    <span data-cell="record-identity" className="flex min-h-10 min-w-0 flex-col justify-center gap-0.5">
      <span className="flex min-w-0 items-center gap-2">
        {leading}
        {nameLine}
      </span>
      <span className="flex items-center gap-1.5 font-mono text-xs text-muted-foreground">
        {reference}
        {active ? <CheckCircle2 className="h-3 w-3 text-primary" aria-hidden /> : null}
      </span>
    </span>
  );
}
