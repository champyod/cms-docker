#!/usr/bin/env bun
/**
 * Type-rank gate.
 *
 * A weight may serve one rank and no other: 800 titles the page, 700 labels a block, 500 is
 * anything read or typed, 400 is prose and metadata. When everything is bold, nothing is bold and
 * the reader loses the cue that says where a block starts.
 *
 * The measurable form of that rule: a heavy weight (700 or heavier) on text at a READING size.
 * A table header at 12px bold is a label doing its job; a list cell at 17.28px bold is the defect,
 * because at that size the weight carries no meaning and the eye has to read every row to find the
 * boundaries. The count is held as debt: it may fall, never rise.
 *
 * Usage: bun scripts/__check_type_rank.mjs [--update]
 */
import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = resolve(process.env.TYPE_RANK_ROOT ?? process.cwd());
const SRC = resolve(process.env.TYPE_RANK_SRC ?? join(ROOT, 'src'));
const BASELINE = resolve(process.env.TYPE_RANK_BASELINE ?? join(ROOT, 'scripts', 'type-rank-baseline.json'));

/** Sizes at which weight stops being a label cue and starts being decoration. */
const READING_SIZE = /\btext-(?:base|lg|xl|2xl|3xl|4xl|5xl)\b/;
/** Arbitrary values are the same rule in a different spelling: text-[17px] is a reading size, font-[700] is a heavy weight. */
const ARBITRARY_READING = /\btext-\[[0-9.]+(?:px|rem|em)\]/;
const ARBITRARY_HEAVY = /\bfont-\[(?:6|7|8|9)[0-9]{2}\]/;
/** The weights that must not sit on a reading size. */
const HEAVY = /\bfont-(?:bold|semibold|extrabold|black)\b/;

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(tsx|ts)$/.test(full)) out.push(full);
  }
  return out;
}

/**
 * Every class string in a file, ONE literal at a time.
 *
 * WHY per-literal: a `cn(a, b)` call holds independent strings, and reading the whole call as one
 * string invents a collision between a size in one argument and a weight in another. The quotes are
 * the boundary, so a size and a weight in different literals are never the same element.
 */
function classStrings(source) {
  const out = [];
  for (const m of source.matchAll(/(['"`])((?:(?!\1)[^\\]|\\.)*)\1/g)) {
    const text = m[2];
    if (/\b(?:text|font|bg|border|gap)-/.test(text)) out.push(text);
  }
  return out;
}

/** Files whose heavy reading-size use the owner approved in a render, with the reason. */
const SANCTIONED = {
  'src/components/core/DeniedPage.tsx': 'the rubber stamp: 24px bold was chosen in the 23d-page render',
};
const counts = {};
for (const file of walk(SRC)) {
  const rel = relative(ROOT, file).replaceAll('\\', '/');
  if (SANCTIONED[rel] !== undefined) continue;
  const source = readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  let hits = 0;
  for (const text of classStrings(source)) {
    // A named pair, or the same pair written as arbitrary values: text-[17px] font-[700] is a heavy reading
    // size and the first version only knew the named steps and weights (2026-12-03).
    if ((READING_SIZE.test(text) || ARBITRARY_READING.test(text)) && (HEAVY.test(text) || ARBITRARY_HEAVY.test(text))) hits += 1;
  }
  if (hits > 0) counts[rel] = hits;
}

const baseline = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')) : { total: 0, files: {} };
const total = Object.values(counts).reduce((a, b) => a + b, 0);

if (process.argv.includes('--update')) {
  writeFileSync(BASELINE, `${JSON.stringify({ total, files: counts }, null, 2)}\n`);
  console.log(`type rank: baseline written with ${total} heavy reading-size use(s) in ${Object.keys(counts).length} file(s)`);
  process.exit(0);
}

const risen = [];
for (const [file, n] of Object.entries(counts)) {
  const allowed = baseline.files[file] ?? 0;
  if (n > allowed) risen.push(`${file}: ${n}, baseline allows ${allowed}`);
}

if (total > baseline.total || risen.length > 0) {
  console.error(`type rank: ${risen.length} file(s) got worse (total ${total}, baseline ${baseline.total})`);
  for (const line of risen) console.error(`  - ${line}`);
  process.exit(1);
}

console.log(
  total < baseline.total
    ? `type rank: OK - ${total} heavy reading-size use(s) in ${Object.keys(counts).length} file(s), ${baseline.total - total} fewer than the baseline`
    : `type rank: OK - ${total} heavy reading-size use(s) in ${Object.keys(counts).length} file(s)`,
);