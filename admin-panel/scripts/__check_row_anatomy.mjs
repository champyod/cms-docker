#!/usr/bin/env bun
/**
 * The row-anatomy gate: topic 17's "one state chip" and "a date range states dates only".
 *
 * WHY this exists: the contests row drew a time-state badge AND a deployed badge, and its runs cell
 * wrapped each date in an icon that repeats what the column header already says. Topic 17 decided one
 * state chip per row and dates only, so this gate reads the shared chip and the one list it was first
 * applied to.
 *
 * Usage: bun scripts/__check_row_anatomy.mjs
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const problems = [];

const chip = read('src/components/core/StateChip.tsx');
for (const required of ['data-chip="state"', 'bg-transparent', 'size-1.5']) {
  if (!chip.includes(required)) problems.push('StateChip is missing ' + required);
}
for (const tone of ['success', 'warning', 'neutral', 'destructive', 'info']) {
  if (!chip.includes(tone + ':')) problems.push('StateChip lost the ' + tone + ' tone');
}

const rows = read('src/components/contests/contest-list/ContestTableRows.tsx');
if (!rows.includes('StateChip')) problems.push('the contests rows no longer use the shared state chip');
if (/\bBadge\b/.test(rows)) problems.push('the contests rows draw a badge again beside the state chip');
if (rows.includes('Deployed')) problems.push('the contests rows state the deployed flag as a second chip again');
if (/Calendar|Clock/.test(rows)) problems.push('the runs cell draws an icon again; topic 17 says dates only');
if (rows.includes('bg-primary/5')) problems.push('the row tint restates the deployed flag a second time');

// The same rule reaches every list whose cell states a state, one list at a time.
const adminList = read('src/components/admins/AdminList.tsx');
if (!/<StateChip tone=\{admin\.enabled/.test(adminList)) {
  problems.push('the admins enabled state is no longer the shared outline chip');
}

const auditColumns = read('src/components/audit/auditColumns.tsx');
if (!auditColumns.includes('<StateChip tone={helpers.resultBadgeVariant')) {
  problems.push('the audit result is a badge again, not the outline chip');
}

const userColumns = read('src/components/users/userColumns.tsx');
if (!/<StateChip tone=\{user\.status/.test(userColumns)) {
  problems.push('the users list states its status with a badge again');
}

const submissionColumns = read('src/components/submissions/submissionColumns.tsx');
if (!/<StateChip tone="destructive" label="Compilation Failed"/.test(submissionColumns)) {
  problems.push('the submissions list states its judging with a badge again');
}
if (submissionColumns.includes('animate-pulse')) problems.push('a running state pulls attention with a pulse again; topic 9 forbids it');
if (!/<span className="text-sm tabular-nums text-foreground">\{score\.toFixed\(0\)\}/.test(submissionColumns)) {
  problems.push('a score is drawn as a chip again instead of a plain number');
}

const patching = read('src/components/security/PatchingPanel.tsx');
if (!patching.includes('StateChip')) problems.push('the patching panel no longer uses the shared state chip');
if (/\bBadge\b/.test(patching)) problems.push('the patching panel draws badges again beside its state chips');

if (problems.length) {
  console.error('row anatomy: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 rows 3 and 17 are the source.');
  process.exit(1);
}

console.log('row anatomy: OK - one outline state chip with its dot, dates stated without icons, deployed flag stated once');
