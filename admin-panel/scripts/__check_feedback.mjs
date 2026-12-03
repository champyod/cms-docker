#!/usr/bin/env bun
/**
 * The feedback gate: topic 21 as a measurement.
 *
 * WHY this exists: the panel reports the outcome of an action in three different ways today — a snackbar,
 * an inline success strip inside the block, or nothing at all. The owner decided (2026-11-30, F3) that
 * the outcome is a snackbar at the corner, and that a reversible action carries its reversal on it.
 *
 * Usage: bun scripts/__check_feedback.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const problems = [];

const hook = read('src/hooks/useActionFeedback.ts');
if (!/from 'sonner'/.test(hook)) problems.push('action feedback no longer uses the snackbar system');
if (!/toast.loading/.test(hook) || !/toast.success/.test(hook) || !/toast.error/.test(hook)) {
  problems.push('the pending, success and failure outcomes are not all snackbars');
}
if (!/interface FeedbackUndo/.test(hook)) problems.push('the hook lost its undo affordance');
if (!/action: labels.undo === undefined \? undefined/.test(hook)) problems.push('the undo action is not passed to the snackbar');
if (/InlineAlert/.test(hook)) problems.push('action feedback renders an inline strip again instead of a snackbar');

// The first consumer of the reversal: a toggle that can be taken back.
const admin = read('src/components/admins/AdminList.tsx');
if (!/undo: \{/.test(admin)) problems.push('the admin toggle no longer offers its reversal on the snackbar');
if (!/keepalive/.test(admin) && !/updateAdmin\(admin\.id, \{ enabled: admin\.enabled \}/.test(admin)) {
  problems.push('the admin toggle undo does not restore the previous state');
}

// The user bulk-edit dialog's outcome moved to the snackbar with topic 21; the call must stay, or the
// action reports to nobody.
const bulkEdit = read('src/components/users/useBulkEditActions.ts');
if (!/toast\.success\(/.test(bulkEdit)) problems.push('the user bulk-edit outcome is no longer announced');

// A success strip inside a block is the shape topic 21 replaced: the message belongs to the moment,
// not to the surface. Every remaining one is debt, held in a ratchet that may only fall.
import { readdirSync, statSync } from 'node:fs';
function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx$/.test(full)) out.push(full);
  }
  return out;
}
const STRIP_BASELINE = resolve(ROOT, 'scripts', 'feedback-strips-baseline.json');
const strips = walk(join(ROOT, 'src'))
  .map((file) => file.replace(ROOT + '/', ''))
  .filter((rel) => {
    const source = read(rel);
    // A success strip that reports an action's outcome: it both renders success and keeps a message.
    // WHY this pattern and the second one: the first version matched only the literal tone="success" and so
    // counted zero while four components passed a ternary — tone={applied ? 'success' : 'destructive'} and the
    // like — which is the same strip with the same job. An independent audit found them on 2026-12-03.
    return /<InlineAlert[^>]*tone="success"/.test(source) || /<InlineAlert[^>]*tone=\{[^}]*'success'/.test(source);
  });
if (process.argv.includes('--update')) {
  writeFileSync(STRIP_BASELINE, JSON.stringify({ strips: [...strips].sort() }, null, 2) + '\n');
  console.log('feedback: baseline written with ' + strips.length + ' success strip(s) left');
  process.exit(0);
}
const stripBaseline = JSON.parse(readFileSync(STRIP_BASELINE, 'utf8'));
for (const file of strips.filter((rel) => !stripBaseline.strips.includes(rel))) {
  problems.push(file + ' draws a success strip for an action outcome; topic 21 says the corner snackbar');
}
for (const file of stripBaseline.strips.filter((rel) => !strips.includes(rel))) {
  problems.push(file + ' left the strip baseline; lower it');
}
if (problems.length) {
  console.error('feedback: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 row 21 is the source.');
  process.exit(1);
}

console.log('feedback: OK - the snackbar system and its reversal hold, the first consumer is the admin toggle, and ' +
  strips.length + ' success strip(s) that report an action outcome remain, each held in the ratchet');