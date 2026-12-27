/**
 * The age of a read that has not run again (DESIGN.md row 23e-strip).
 *
 * The strip is a ticket stub: the age sits on the stub, a dashed perforation divides it from the
 * sentence that says nothing failed, and the refresh is the tear-off on the right. It is one row
 * tall, square, and filled only with the quiet secondary tint.
 */
export interface StaleStripProps {
  /** How old the read is, already formatted by the caller. */
  readonly age: string;
  /** What did not fail, in the caller's words. */
  readonly note: string;
  readonly refreshLabel: string;
  readonly onRefresh: () => void;
}

export function StaleStrip({ age, note, refreshLabel, onRefresh }: StaleStripProps): React.JSX.Element {
  return (
    <div data-stale-strip="" className="stale-strip">
      <span className="stale-strip-age">{age}</span>
      <span aria-hidden="true" className="stale-strip-perforation" />
      <span className="stale-strip-note">{note}</span>
      <button type="button" onClick={onRefresh} className="stale-strip-refresh">
        {refreshLabel}
      </button>
    </div>
  );
}
