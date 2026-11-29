#!/usr/bin/env bun
/**
 * The counts gate: topic 16a as a measurement, not a habit.
 *
 * WHY this exists: the security overview drew ten totals as hand-framed tiles, and the first proposals
 * for 16a replaced them with bars that had no scale, a reference column that did the reader's thinking,
 * and a repeated state. The owner chose an urgency-sorted table with a trend only where history exists
 * and a way into every detail (2026-11-29).
 *
 * Usage: bun scripts/__check_counts.mjs
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const problems = [];

const table = read('src/components/core/CountsTable.tsx');
for (const required of ['TONE_WEIGHT', 'Trend', 'Open', 'Sparkline']) {
  if (!table.includes(required)) problems.push('CountsTable is missing ' + required);
}
if (!table.includes('sortByUrgency(counts)')) problems.push('CountsTable no longer sorts its rows by urgency');
if (/Reference|Target/.test(table)) problems.push('CountsTable states a reference or target again; the owner removed that column');
if (!/series\.length > 1/.test(table)) problems.push('CountsTable draws a trend without at least two points');

const sparkline = read('src/components/core/Sparkline.tsx');
if (!/values\.length < 2/.test(sparkline)) problems.push('Sparkline draws a line through fewer than two points');

const page = read('src/app/[locale]/(authenticated)/security/overview/page.tsx');
if (!/counts=\{/.test(page)) problems.push('the security overview no longer passes counts');
if (/totals=/.test(page)) problems.push('the security overview passes totals again');
if (!page.includes('bucketDailyCounts(banned.bans.map')) problems.push('the security overview attaches no stored series to a count');

if (problems.length) {
  console.error('counts: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 row 16a is the source.');
  process.exit(1);
}

console.log('counts: OK - urgency-sorted table, trend only from at least two stored points, no reference column, every row opens its detail');
