#!/usr/bin/env bun
/**
 * The identity gate: topic 17's name-and-id rule, and the amendment to topic 7 it forced.
 *
 * WHY this exists: row 17 says the name is the row's identity with the id beneath it; row 7 fixed the
 * row at 32px. The owner amended row 7 on 2026-11-29: an identity row is 40px. The contests list had
 * grown its own copy of that cell, so a second list could quietly grow a third height. This gate reads
 * the one component, the list that uses it, and the amended value.
 *
 * Usage: bun scripts/__check_identity.mjs
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const REPO = resolve(ROOT, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const problems = [];

const cell = read('src/components/core/RecordIdentityCell.tsx');
for (const required of ['data-cell="record-identity"', 'min-h-10', 'font-mono text-xs']) {
  if (!cell.includes(required)) problems.push('RecordIdentityCell is missing ' + required);
}
// The id is the second line and the name the first: this is the whole rule.
// Both branches (a linked row and a plain row) must render the name as their first line.
const renderedNames = (cell.match(/>\s*\{name\}\s*</g) ?? []).length;
if (renderedNames < 2) problems.push('RecordIdentityCell no longer draws the name on the first line of both branches');
const referenceLine = /font-mono text-xs text-muted-foreground">([\s\S]*?)<\/span>/.exec(cell)?.[1] ?? '';
if (!referenceLine.includes('{reference}')) problems.push('RecordIdentityCell no longer draws the reference on the second line');

// The same rule reaches every record list that shows a name and an id, one list at a time.
const identityLists = [
  ['src/components/admins/AdminList.tsx', 'the admins list'],
  ['src/components/teams/teamColumns.tsx', 'the teams list'],
  ['src/components/tasks/taskColumns.tsx', 'the tasks list'],
  ['src/components/groups/groupColumns.tsx', 'the groups list'],
];
for (const [file, name] of identityLists) {
  const source = read(file);
  if (!/<RecordIdentityCell[\s>]/.test(source)) problems.push(name + ' draws its own identity cell again');
  if (/key: 'id'/.test(source)) problems.push(name + ' leads with an id column again; topic 17 says never first');
}

const contestRows = read('src/components/contests/contest-list/ContestTableRows.tsx');
if (!contestRows.includes('RecordIdentityCell')) {
  problems.push('the contests list no longer uses the shared identity cell');
}
if (contestRows.includes('flex min-w-0 flex-col gap-0.5')) {
  problems.push('the contests list draws its own identity cell again');
}

// The amended value is the owner's, so it is read from the record, not restated here.
const design = readFileSync(join(REPO, 'admin-panel/DESIGN.md'), 'utf8');
if (!design.includes('identity row 40px')) {
  problems.push('DESIGN.md row 7 no longer records the 40px identity row');
}

if (problems.length) {
  console.error('identity: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 rows 7 and 17 are the source; change them first.');
  process.exit(1);
}

console.log('identity: OK - one shared cell, name above its reference, identity row 40px, contests list uses it');
