#!/usr/bin/env bun
/**
 * The record gate: DESIGN.md's two sections must stay two sections.
 *
 * WHY this exists: the queue drifted to hold twenty-three rows that carried a decision, a value and a date.
 * A reader opening the file to ask "what is still mine to decide?" met a twenty-three-row list of things
 * already decided, and the one genuinely open topic was buried among them. The sections are the file's
 * whole contract, so they are measured here rather than trusted.
 *
 * Usage: bun scripts/__check_design_record.mjs
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const file = 'admin-panel/DESIGN.md';
const problems = [];

const lines = readFileSync(join(ROOT, '..', file), 'utf8').split('\n');
const sectionOneAt = lines.findIndex((line) => line.startsWith('## 1.'));
const sectionTwoAt = lines.findIndex((line) => line.startsWith('## 2.'));
const sectionThreeAt = lines.findIndex((line) => line.startsWith('## 3.'));
if (sectionOneAt === -1 || sectionTwoAt === -1 || sectionThreeAt === -1) {
  console.error('record: DESIGN.md lost one of its two sections');
  process.exit(1);
}

const isRow = (line) => /^\| [A-Za-z0-9-]+ \|/.test(line) && !line.startsWith('| # |') && !line.startsWith('| Topic |');
const isDated = (line) => /\| 20\d\d-\d\d-\d\d/.test(line);

const decided = lines.slice(sectionOneAt, sectionTwoAt).filter(isRow);
const queue = lines.slice(sectionTwoAt, sectionThreeAt).filter(isRow);

for (const row of queue.filter(isDated)) {
  problems.push('a decided row sits in the open queue: ' + row.split('|')[1].trim());
}
// A row in section 1 is a decision: it needs the topic, the VALUE and the date, so a half-written row is caught.
// WHY the value cell and not only the date: an independent audit inserted a row with a date and an empty value
// and the first version of this gate accepted it as decided (2026-12-03).
const valueCell = (row) => row.split('|')[4]?.trim() ?? '';
const dateCell = (row) => row.split('|')[5]?.trim() ?? '';
for (const row of decided) {
  if (valueCell(row) === '' && !row.startsWith('| C |')) {
    problems.push('a decided row carries no value: ' + (row.split('|')[1] ?? '').trim());
  }
  if (!/^20\d\d-\d\d-\d\d/.test(dateCell(row)) && !row.startsWith('| C |')) {
    problems.push('a decided row carries no date in its date column: ' + (row.split('|')[1] ?? '').trim());
  }
}
// The original rule stays: a row in section 1 must carry a date somewhere.
for (const row of decided) {
  if (!isDated(row) && !row.startsWith('| C |')) problems.push('a decided row carries no date: ' + row.split('|')[1].trim());
}

const ids = {};
for (const row of [...decided, ...queue]) {
  const id = row.split('|')[1].trim();
  ids[id] = (ids[id] ?? 0) + 1;
}
for (const [id, count] of Object.entries(ids)) {
  if (count > 1) problems.push('topic ' + id + ' appears ' + count + ' times');
}

if (problems.length) {
  console.error('record: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md sections 1 and 2 are the contract: decided rows carry value and date, open rows carry neither.');
  process.exit(1);
}

console.log('record: OK - ' + decided.length + ' decided row(s) with their dates, and ' + queue.length + ' open row(s) in the queue');