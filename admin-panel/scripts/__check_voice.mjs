#!/usr/bin/env bun
/**
 * The voice gate: topic C1.
 *
 * WHY this exists: the panel's copy had grown three habits the owner rejected on 2026-12-01 when he chose
 * the dry voice: it addressed the reader ("you need…", "adjust your search"), it exclaimed ("Saved
 * successfully!"), and it asked politely in the middle of a procedure ("Please follow…"). A state states a
 * fact; the panel does not talk to the reader and does not celebrate.
 *
 * Usage: bun scripts/__check_voice.mjs
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const problems = [];

// Both languages: the Thai side addresses the reader with คุณ and claims the panel's own work with ของเรา.
const SECOND_PERSON = /\b(you|your|yours|yourself|we|our|ours|us)\b|คุณ|ของเรา/i;
// Thai politeness: กรุณา is the request form the dry voice does not use, and it survived the English pass
// until the Thai falsification exposed it.
const POLITE = /\bplease\b|กรุณา/i;

function walkStrings(value, path, out) {
  if (typeof value === 'string') { out.push([path, value]); return; }
  if (value !== null && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) walkStrings(child, path + '.' + key, out);
  }
}

for (const locale of ['en', 'th']) {
  const dict = JSON.parse(readFileSync(join(ROOT, 'src/dictionaries', locale + '.json'), 'utf8'));
  const strings = [];
  walkStrings(dict, '', strings);
  for (const [path, value] of strings) {
    if (SECOND_PERSON.test(value)) problems.push(locale + path + ' addresses the reader: ' + value.slice(0, 60));
    if (value.includes('!')) problems.push(locale + path + ' exclaims: ' + value.slice(0, 60));
    if (POLITE.test(value)) problems.push(locale + path + ' is polite in a procedure: ' + value.slice(0, 60));
  }
}

if (problems.length) {
  console.error('voice: ' + problems.length + ' problem(s)');
  for (const problem of problems.slice(0, 12)) console.error('  - ' + problem);
  console.error('\nDESIGN.md §2 row C1 is the source: dry and factual, no second person, no exclamation, no please.');
  process.exit(1);
}

console.log('voice: OK - the panel states facts: no second person, no exclamation and no please in either dictionary');
