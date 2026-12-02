#!/usr/bin/env bun
/**
 * The dictionary gate: copy parity and copy with no reader.
 *
 * WHY this exists: two classes of defect kept reaching the panel. A key added to English and forgotten in
 * Thai shipped an English string under a Thai page, and a string whose only reader was removed stayed in
 * the file for ever — sixteen of those appeared when the empty rows stopped explaining themselves.
 *
 * The second rule is a ratchet, not a verdict: the leaf-name test is blunt on purpose, so it reports a
 * count that may only fall rather than deleting a key that a dynamic access could still reach.
 *
 * Usage: bun scripts/__check_dictionary.mjs [--update]
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const problems = [];

function leaves(value, path, out) {
  if (typeof value === 'string') { out.push(path); return; }
  if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) leaves(child, path + '.' + key, out);
  return out;
}

const en = JSON.parse(read('src/dictionaries/en.json'));
const th = JSON.parse(read('src/dictionaries/th.json'));
const enLeaves = leaves(en, '', []);
const thLeaves = leaves(th, '', []);
const enSet = new Set(enLeaves);
const thSet = new Set(thLeaves);

for (const key of enLeaves.filter((key) => !thSet.has(key))) problems.push('missing in th: ' + key);
for (const key of thLeaves.filter((key) => !enSet.has(key))) problems.push('missing in en: ' + key);

// The empty-row decision left no explanation copy behind.
for (const locale of ['en', 'th']) {
  const raw = read('src/dictionaries/' + locale + '.json');
  if (/"emptyDescription"/.test(raw)) problems.push(locale + ' still carries an empty description string');
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === '.next') continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/(\.tsx|\.ts)$/.test(full)) out.push(full);
  }
  return out;
}
const sources = [...walk(join(ROOT, 'src')), ...walk(join(ROOT, 'tests'))]
  .filter((file) => !file.includes('/dictionaries/'))
  .map((file) => readFileSync(file, 'utf8'))
  .join('\n');

// A key is "read" when its distinctive leaf name appears in the code that could reach it.
const unread = enLeaves
  .filter((path) => path.split('.').pop().length >= 9)
  .filter((path) => !sources.includes(path.split('.').pop()));

const BASELINE = resolve(ROOT, 'scripts', 'dictionary-baseline.json');
if (process.argv.includes('--update')) {
  writeFileSync(BASELINE, JSON.stringify({ unread: unread.sort() }, null, 2) + '\n');
  console.log('dictionary: baseline written with ' + unread.length + ' key(s) whose leaf name no code reads');
  process.exit(0);
}
const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
for (const path of unread.filter((path) => !baseline.unread.includes(path))) {
  problems.push(path + ' has no reader any more; remove it rather than leaving dead copy');
}
for (const path of baseline.unread.filter((path) => !unread.includes(path))) {
  problems.push(path + ' left the baseline; lower it');
}

if (problems.length) {
  console.error('dictionary: ' + problems.length + ' problem(s)');
  for (const problem of problems.slice(0, 14)) console.error('  - ' + problem);
  console.error('\nDESIGN.md §2 row C1 and §1 row 23a-copy are the sources for the copy rules.');
  process.exit(1);
}

console.log('dictionary: OK - both languages carry the same ' + enLeaves.length + ' keys, no empty-row explanation string survives, and ' + unread.length + ' key(s) remain without a static reader (a ratchet that may only fall)');
