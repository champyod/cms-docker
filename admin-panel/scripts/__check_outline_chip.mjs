#!/usr/bin/env bun
/**
 * The outline-chip gate: topic 3's "a status reads as an outline chip by default".
 *
 * WHY this exists: the panel grew a filled Badge for every status, and the filled chip is the one
 * topic 3 allows only where a state must shout. The states that moved to StateChip stay measured here,
 * so a later edit cannot quietly put a filled badge back on a state.
 *
 * Usage: bun scripts/__check_outline_chip.mjs
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const problems = [];

const states = [
  ['src/components/contests/contest-detail/ContestStatusCard.tsx', 'the contest status'],
  ['src/components/dashboard/ServiceStateCard.tsx', 'the service state strip'],
  ['src/components/deployments/DeployStatusPanel.tsx', 'the deployment phase'],
  ['src/components/security/SecuritySignalCard.tsx', 'the security verdict'],
];
for (const [file, name] of states) {
  const source = read(file);
  if (!source.includes('<StateChip')) problems.push(name + ' is no longer an outline chip');
  if (/<Badge[\s>]/.test(source)) problems.push(name + ' draws a filled Badge again');
}

const contestStatus = read('src/components/contests/contest-detail/ContestStatusCard.tsx');
if (contestStatus.includes('animate-pulse')) problems.push('the contest status pulls attention with a pulse again; topic 9 forbids it');

if (problems.length) {
  console.error('outline chip: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 rows 3 and 9 are the source.');
  process.exit(1);
}

console.log('outline chip: OK - four state surfaces draw the outline chip, and no state pulls attention with motion');
