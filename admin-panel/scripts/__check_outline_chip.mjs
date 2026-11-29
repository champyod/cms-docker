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
  ['src/components/backup-restore/ScheduleRow.tsx', 'the backup schedule state'],
  ['src/components/backup-restore/RestorePreviewPanel.tsx', 'the restore statuses'],
  ['src/components/submissions/LaneBoard.tsx', 'the lane board queue states'],
  ['src/components/submissions/TestcaseDetailTable.tsx', 'the testcase verdict'],
  ['src/components/security/TlsPanel.tsx', 'the certificate flags'],
  ['src/components/workers/WorkerNodeRow.tsx', 'the worker lag state'],
];
for (const [file, name] of states) {
  if (!read(file).includes('<StateChip')) problems.push(name + ' is no longer an outline chip');
}

if (read('src/components/contests/contest-detail/ContestStatusCard.tsx').includes('animate-pulse')) {
  problems.push('the contest status pulls attention with a pulse again; topic 9 forbids it');
}
if (read('src/components/backup-restore/RestorePreviewPanel.tsx').includes('STATUS_VARIANT')) {
  problems.push('the restore status map is a badge-variant map again, not tones');
}
if (!read('src/components/backup-restore/RestorePreviewPanel.tsx').includes('<StateChip tone={STATUS_TONE[record.status]}')) {
  problems.push('the per-table restore status is a filled badge again');
}
if (read('src/components/backup-restore/ScheduleRow.tsx').includes('<Badge variant={schedule.enabled')) {
  problems.push('the schedule enabled state is a filled badge again');
}
if (/<Badge[\s>]/.test(read('src/components/submissions/LaneBoard.tsx'))) {
  problems.push('the lane board draws a filled Badge again');
}
if (/<Badge[\s>]/.test(read('src/components/submissions/TestcaseDetailTable.tsx'))) {
  problems.push('the testcase verdict draws a filled Badge again');
}
if (/<Badge[\s>]/.test(read('src/components/security/TlsPanel.tsx'))) {
  problems.push('the certificate flags draw a filled Badge again');
}
if (read('src/components/workers/WorkerNodeRow.tsx').includes('variant="destructive"')) {
  problems.push('the worker lag state is a filled badge again');
}

if (problems.length) {
  console.error('outline chip: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 rows 3 and 9 are the source.');
  process.exit(1);
}

console.log('outline chip: OK - ten state surfaces draw the outline chip, no state pulls attention with motion');
