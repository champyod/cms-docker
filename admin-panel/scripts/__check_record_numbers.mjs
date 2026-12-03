#!/usr/bin/env bun
/**
 * Record-numbers gate: the numbers the record prints are the numbers the gates hold.
 *
 * WHY: the record's prose has drifted three times — the status ratchet re-based from 178 to 158, the control heights
 * changed when the rule widened, and an audit found older figures still standing beside newer ones. A number in prose
 * has no gate under it unless one is written. The ledger block in DESIGN-SCAFFOLD is that contract: every row names a
 * gate and its count, and this gate compares each to the gate's own baseline file.
 *
 * Usage: bun scripts/__check_record_numbers.mjs
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const LEDGER = resolve(ROOT, 'DESIGN-SCAFFOLD.md');
const text = readFileSync(LEDGER, 'utf8');
const begin = text.indexOf('<!-- ratchet-ledger:begin -->');
const end = text.indexOf('<!-- ratchet-ledger:end -->');
if (begin === -1 || end === -1) {
  console.error('record numbers: the ratchet ledger is missing from DESIGN-SCAFFOLD.md');
  process.exit(1);
}
const rows = text.slice(begin, end).split('\n').filter((line) => /^\| `design:[a-z-]+` \|/.test(line));
const baselineOf = {
  'design:status-colour': ['status-colour-baseline.json', (data) => data.total],
  'design:raw-controls': ['raw-controls-baseline.json', (data) => data.total],
  'design:label-class': ['label-class-baseline.json', (data) => data.total],
  'design:field-copy': ['field-copy-baseline.json', (data) => data.total],
  'design:copy-literal': ['copy-literal-baseline.json', (data) => data.total],
  'design:empty-row': ['empty-row-baseline.json', (data) => data.files.length],
  'design:dialog': ['dialog-width-baseline.json', (data) => data.dialogs.length],
  'design:feedback': ['feedback-strips-baseline.json', (data) => data.strips.length],
  'design:control-height': ['control-height-baseline.json', (data) => data.forty.length],
};
const problems = [];
for (const row of rows) {
  const name = /`(design:[a-z-]+)`/.exec(row)?.[1];
  const count = Number(/(?:\|\s*)(\d+)(?:\s*\|)/.exec(row.slice(row.indexOf(name)))?.[1]);
  if (name === undefined || Number.isNaN(count)) { problems.push('a ledger row cannot be read: ' + row.slice(0, 60)); continue; }
  const entry = baselineOf[name];
  if (entry === undefined) continue;
  const data = JSON.parse(readFileSync(resolve(ROOT, 'scripts', entry[0]), 'utf8'));
  const actual = entry[1](data);
  if (actual !== count) problems.push(name + ' says ' + count + ' in the record and ' + actual + ' in its baseline');
}
const named = rows.map((row) => /`(design:[a-z-]+)`/.exec(row)?.[1]).filter(Boolean);
for (const gate of Object.keys(baselineOf)) {
  if (!named.includes(gate)) problems.push(gate + ' has a baseline but no ledger row');
}
if (problems.length > 0) {
  console.error('record numbers: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  process.exit(1);
}
console.log('record numbers: OK - ' + rows.length + ' ledger row(s) agree with the gates they name');