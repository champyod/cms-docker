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
import { readFileSync } from 'node:fs';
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

if (problems.length) {
  console.error('feedback: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 row 21 is the source.');
  process.exit(1);
}

console.log('feedback: OK - an action reports through a corner snackbar, a reversible action carries its reversal on it, and the first consumer is the admin toggle');
