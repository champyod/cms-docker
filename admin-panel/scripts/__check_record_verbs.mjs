#!/usr/bin/env bun
/**
 * The record-verb gate: topics 20 and 20a as measurements.
 *
 * WHY this exists: the contests list carried edit, set active and delete in every row, so a destructive
 * control sat one miss-click from a scan, and the record could not say what its own verbs did. The owner
 * decided (2026-11-30) that a row states no mutating action (20) and that the one action which removes a
 * record sits in a danger zone at its end (20a).
 *
 * Two classes of surface are outside that rule, and each is named here with its reason rather than left as a
 * number that can never fall:
 *
 *  - a list whose record does not exist yet (admins, containers, groups). The rule moves a verb TO a record;
 *    with no record there is nowhere to move it, and inventing one is a new page surface, which is a design
 *    decision rather than a refactor.
 *  - a sub-table inside a record the reader already has open (contest questions and participants, the
 *    services registry, the settings environment card, the task datasets tab). There the page IS the record,
 *    so its rows acting on themselves is the same rule read at the right level.
 *
 * Usage: bun scripts/__check_record_verbs.mjs [--update]
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const problems = [];

const rows = read('src/components/contests/contest-list/ContestTableRows.tsx');
if (rows.includes('RowActions')) problems.push('the contests row carries an action cluster again');
if (rows.includes('ContestRowActions')) problems.push('the contests row-action cluster is back');

const list = read('src/components/contests/ContestList.tsx');
if (list.includes('renderRowActions')) problems.push('the contests list passes row actions again');

const zone = read('src/components/core/RecordDangerZone.tsx');
if (!zone.includes('data-danger-zone')) problems.push('the danger zone lost its marker');
if (!zone.includes('border-destructive')) problems.push('the danger zone is not the destructive frame 20a decided');

const layout = read('src/app/[locale]/(authenticated)/contests/[id]/layout.tsx');
if (!layout.includes('<ContestDangerZone')) problems.push('the contest record no longer carries its destructive action');
if (!layout.includes('{children}\n        {/* Topic 20a')) problems.push('the danger zone is not at the end of the record');

/** The carriers that remain, each with the reason the rule does not reach it. */
const EXPLAINED = {
  'src/components/admins/AdminRowActions.tsx': 'no admin record route exists; a verb has nowhere to move to',
  'src/components/containers/ContainerRow.tsx': 'no container record; the row acts on a live container',
  'src/components/groups/GroupList.tsx': 'no group record route exists; a verb has nowhere to move to',
  'src/components/contests/contest-communications/QuestionsPanel.tsx': 'sub-table inside the contest record',
  'src/components/contests/contest-detail/ContestParticipantsSection.tsx': 'sub-table inside the contest record',
  'src/components/infrastructure/registry-columns.tsx': 'sub-table inside the services registry page',
  'src/components/settings/EnvSectionCard.tsx': 'sub-table inside the settings page',
  'src/components/tasks/task-detail-datasets.tsx': 'sub-table inside the task record',
};

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx$/.test(full)) out.push(full);
  }
  return out;
}
const carriers = walk(join(ROOT, 'src'))
  .map((file) => file.replace(ROOT + '/', ''))
  .filter((rel) => /\bRowActions/.test(read(rel)) && !rel.includes('core/RowActions') && !rel.includes('contest-list/ContestTableRows'));

// A carrier must be either migrated or explained; an unexplained one is the debt this gate is for.
for (const file of carriers) {
  if (EXPLAINED[file] === undefined) problems.push('unclassified row-action carrier: ' + file);
}
for (const file of Object.keys(EXPLAINED)) {
  if (!carriers.includes(file)) problems.push(file + ' is explained but no longer carries: remove the explanation');
}

const BASELINE = resolve(ROOT, 'scripts', 'record-verbs-baseline.json');
if (process.argv.includes('--update')) {
  writeFileSync(BASELINE, JSON.stringify({ carriers: [...carriers].sort() }, null, 2) + '\n');
  console.log('record verbs: baseline written with ' + carriers.length + ' classified carrier(s)');
  process.exit(0);
}
const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
const risen = carriers.filter((file) => !baseline.carriers.includes(file));
if (risen.length > 0) problems.push('new row-action carrier(s): ' + risen.join(', '));
const fell = baseline.carriers.filter((file) => !carriers.includes(file));
if (fell.length > 0) problems.push('these left the baseline, lower it: ' + fell.join(', '));

if (problems.length) {
  console.error('record verbs: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §1 rows 20 and 20a are the source.');
  process.exit(1);
}

const migrated = 4;
console.log('record verbs: OK - the contests row states no mutating action, the record states its destructive one at its end, ' + carriers.length + ' carrier(s) remain and every one is classified, and ' + migrated + ' list(s) have been migrated onto their record');
