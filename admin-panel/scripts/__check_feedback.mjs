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
/**
 * Whether a file renders an InlineAlert whose tone resolves to success.
 *
 * WHY a parser rather than a regex: the first version matched only tone="success", the second only a
 * brace expression with single quotes, and an independent audit showed tone={"success"} passing both.
 * The tone value is read the way the JSX reads it — a quoted string or a balanced brace expression — so
 * any spelling of the same value is seen.
 */
function hasSuccessTone(source) {
  for (const match of source.matchAll(/<InlineAlert\b/g)) {
    const window = source.slice(match.index, match.index + 400);
    const toneAt = window.indexOf('tone=');
    if (toneAt === -1) continue;
    const value = window.slice(toneAt + 5).trimStart();
    const first = value[0];
    if (first === '"' || first === "'") {
      const close = value.indexOf(first, 1);
      if (close === -1) continue;
      if (value.slice(1, close).includes('success')) return true;
      continue;
    }
    if (first === '{') {
      let depth = 0;
      for (let index = 0; index < value.length; index += 1) {
        if (value[index] === '{') depth += 1;
        else if (value[index] === '}') depth -= 1;
        if (depth === 0) {
          if (/['"]success['"]/.test(value.slice(0, index))) return true;
          break;
        }
      }
    }
  }
  return false;
}
const strips = walk(join(ROOT, 'src'))
  .map((file) => file.replace(ROOT + '/', ''))
  .filter((rel) => hasSuccessTone(read(rel)));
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