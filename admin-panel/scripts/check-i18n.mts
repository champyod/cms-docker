#!/usr/bin/env bun
/**
 * Dictionary parity gate: every en key has a th key, every th key has an en key, and each pair
 * carries the same interpolation parameters. Exit 0 when the two dictionaries match.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const en = JSON.parse(readFileSync(join(ROOT, 'src', 'dictionaries', 'en.json'), 'utf8')) as unknown;
const th = JSON.parse(readFileSync(join(ROOT, 'src', 'dictionaries', 'th.json'), 'utf8')) as unknown;
const problems: string[] = [];

type Flat = Map<string, string>;

function flatten(value: unknown, prefix = '', out: Flat = new Map()): Flat {
  if (typeof value === 'string') {
    out.set(prefix, value);
    return out;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    out.set(prefix, JSON.stringify(value));
    return out;
  }
  for (const [key, entry] of Object.entries(value)) {
    flatten(entry, prefix === '' ? key : `${prefix}.${key}`, out);
  }
  return out;
}

function params(text: string): string {
  const names = new Set<string>();
  for (const match of text.matchAll(/\{([a-zA-Z0-9_]+)\}/g)) names.add(match[1]);
  return [...names].sort().join(',');
}

const enFlat = flatten(en);
const thFlat = flatten(th);

for (const key of enFlat.keys()) {
  if (!thFlat.has(key)) problems.push(`th missing key: ${key}`);
}
for (const key of thFlat.keys()) {
  if (!enFlat.has(key)) problems.push(`en missing key: ${key}`);
}

let pairs = 0;
for (const [key, value] of enFlat) {
  const other = thFlat.get(key);
  if (other === undefined) continue;
  pairs += 1;
  const expected = params(value);
  const actual = params(other);
  if (expected !== actual) {
    problems.push(`placeholder mismatch at ${key}: en [${expected}] vs th [${actual}]`);
  }
}

if (problems.length > 0) {
  for (const problem of problems) console.log(`FAIL ${problem}`);
  console.log(`\n${problems.length} dictionary defect(s)`);
  process.exit(1);
}

console.log(`PASS i18n: ${enFlat.size} en keys and ${thFlat.size} th keys match, ${pairs} placeholder sets agree`);
