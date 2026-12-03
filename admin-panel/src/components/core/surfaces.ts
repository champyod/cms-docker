/**
 * Shared surface classes for the frames a block draws inside itself.
 *
 * WHY a constant and not a component: these are identical literals repeated across files (nine for the plain frame,
 * six for the muted one), and folding them moves no pixel — the class string is unchanged. A component would choose
 * padding and colour policy; a constant only stops the string from being retyped.
 */
export const PANEL_FRAME = 'rounded-none border border-border p-3';

/** The same frame on the muted ground: a nested block that has to sit back from its parent. */
export const MUTED_PANEL = 'bg-muted/30 p-3 rounded-none border border-border';

/** A list of rows that rules itself with a border and a divider between its entries. */
export const LIST_FRAME = 'divide-y divide-border rounded-none border border-border';
