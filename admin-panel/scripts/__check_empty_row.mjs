#!/usr/bin/env bun
/**
 * The empty-row words: topic 23a-copy.
 *
 * WHY this exists: an empty block explained itself — "Create a contest to get started. It appears here as
 * soon as it exists." — beside a page that already offered the create button. The owner chose the absence
 * and the control on 2026-12-01, under the dry voice C1 had just fixed.
 *
 * Usage: bun scripts/__check_empty_row.mjs [--update]
 */
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const problems = [];

// The archetype every list page uses states the absence only.
const contestsPage = read('src/app/[locale]/(authenticated)/contests/page.tsx');
if (/emptyDescription/.test(contestsPage)) problems.push('the contests archetype explains its emptiness again');
// The table's own fallback is one sentence, not a title and a description.
const table = read('src/components/core/ResponsiveTable.tsx');
if (/description="Table has no rows/.test(table)) problems.push('the table fallback carries a description again');

// The key itself is gone from both dictionaries, so no page can reach for it.
for (const locale of ['en', 'th']) {
  const dict = JSON.parse(read('src/dictionaries/' + locale + '.json'));
  if (dict.contests?.list?.emptyDescription !== undefined) problems.push(locale + ' still carries the contests empty description');
  // The tab error boundary's retired sentence: a failed surface is one line (23c-copy).
  if (dict.states?.retry?.description !== undefined) problems.push(locale + ' carries the retired retry description');
}

// A ratchet over the empty states that still carry a description: it may only fall.
function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx$/.test(full)) out.push(full);
  }
  return out;
}
const withDescription = walk(join(ROOT, 'src'))
  .map((file) => file.replace(ROOT + '/', ''))
  .filter((rel) => /<EmptyState[^>]*description=/.test(read(rel).replace(/\n/g, ' ')));

// A sentence beside the surface explains the emptiness just as well as a description prop does: an independent
// audit put <p>Create an item to get started.</p> next to the EmptyState and the prop-only detector stayed green
// (2026-12-03). The rule is about the explanation, not where it is passed.
const SIBLING_VERB = /<(p|Text)[^>]*>[^<]*(?:create|add|choose|select|pick|start|press|use the)[^<]*<\/\1>/i;
const withSiblingSentence = walk(join(ROOT, 'src'))
  .map((file) => file.replace(ROOT + '/', ''))
  .filter((rel) => {
    const source = read(rel);
    for (const match of source.matchAll(/<EmptyState\b/g)) {
      const after = source.slice(match.index, match.index + 400);
      if (SIBLING_VERB.test(after)) return true;
    }
    return false;
  });

const BASELINE = resolve(ROOT, 'scripts', 'empty-row-baseline.json');
if (process.argv.includes('--update')) {
  writeFileSync(BASELINE, JSON.stringify({ files: withDescription.sort(), siblingFiles: withSiblingSentence.sort() }, null, 2) + '\n');
  console.log('empty row: baseline written with ' + withDescription.length + ' file(s) still explaining an emptiness');
  process.exit(0);
}
const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
const siblingNewcomers = withSiblingSentence.filter((rel) => !(baseline.siblingFiles ?? []).includes(rel));
for (const rel of siblingNewcomers) problems.push(rel + ' states the explanation beside the empty surface instead of leaving it to the control');
const newcomers = withDescription.filter((rel) => !baseline.files.includes(rel));
const leavers = baseline.files.filter((rel) => !withDescription.includes(rel));
for (const rel of newcomers) problems.push(rel + ' explains an emptiness that 23a-copy leaves to the control');
for (const rel of leavers) problems.push(rel + ' left the baseline; lower it');

if (problems.length) {
  console.error('empty row: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  console.error('\nDESIGN.md §2 rows 23a and 23a-copy are the source.');
  process.exit(1);
}

console.log('empty row: OK - the absence and the control, no explanation line, ' + withSiblingSentence.length + ' sibling sentence(s) beside an empty surface, and ' + withDescription.length + ' empty state(s) still to migrate (a ratchet that may only fall)');