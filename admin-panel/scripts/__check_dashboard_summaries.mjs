#!/usr/bin/env bun
/**
 * The dashboard-summary gate: topic 14b-5a as a measurement.
 *
 * WHY this exists: row 14b-5 recorded ten summaries, the page drifted to eight different ones, and the
 * owner chose the recorded set on 2026-11-30. Without a gate the strip drifts again the next time a
 * read is renamed.
 *
 * Usage: bun scripts/__check_dashboard_summaries.mjs
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const problems = [];

const page = read('src/app/[locale]/(authenticated)/page.tsx');

/** The recorded order, and the id each row must carry in that order. */
const ORDER = ['judgeQueue', 'answersSent', 'answersToCheck', 'nextDeadline', 'people', 'questionsWaiting', 'backup', 'adminActions', 'tasks'];
const found = [...page.matchAll(/id: '(judgeQueue|answersSent|answersToCheck|nextDeadline|people|questionsWaiting|backup|adminActions|tasks)'/g)].map((match) => match[1]);
if (found.join(' ') !== ORDER.join(' ')) {
  problems.push('the strip order is ' + found.join(' ') + ', the recorded order is ' + ORDER.join(' '));
}

// The eight the page happened to render are dropped; a summary that creeps back is a drift.
for (const dropped of ['adminAccounts', 'groupsCount', 'monitorTargets', 'bansCount', 'participantsCount']) {
  if (page.includes(dropped)) problems.push('the strip states ' + dropped + ' again; 14b-5a dropped it');
}
if (!/canSeeEvaluation\s*\?\s*{ id: 'judgeQueue'/.test(page)) problems.push('the judge queue row is no longer pruned by its own permission');
if (!page.includes('queuedSubmissions')) problems.push('the judge queue is not counted as submissions with no result row');

// The tenth is stated as absent, with the reason, so a later reader sees a decision not an oversight.
if (!/services/.test(page)) problems.push('the page no longer says why "services" is absent');
if (!page.includes('getServiceStatus') || !page.includes('audit')) {
  problems.push('the reason "services waits for a read that does not audit itself" is gone');
}

const dict = JSON.parse(read('src/dictionaries/en.json'));
for (const key of ['judgeQueue', 'answersSent', 'answersToCheck', 'nextDeadlineLabel', 'questionsWaiting', 'backupSummary', 'adminActions', 'tasksTotal']) {
  if (!dict.dashboard[key]) problems.push('the dashboard dictionary lost ' + key);
}

if (problems.length) {
  console.error('dashboard summaries: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 row 14b-5a is the source.');
  process.exit(1);
}

console.log('dashboard summaries: OK - nine summaries in the recorded order, the dropped five stay dropped, and the absent tenth is explained');
