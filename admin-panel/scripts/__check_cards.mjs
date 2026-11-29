#!/usr/bin/env bun
/**
 * The card gate: topic 15 as a measurement, not a habit.
 *
 * WHY this exists: the card is the container every page is built out of, so one drift in its surface
 * changes every screen at once while every contrast pair keeps passing. The values are recorded in
 * DESIGN.md §1 row 15, and this gate re-reads them from the files that actually paint a card.
 *
 * It also holds the two rules a value alone cannot state: a card names its block, and a surface
 * carries at most three. Both are ratchets against a checked-in baseline, because the pages that
 * still break them are rebuilt one at a time; a count may only fall.
 *
 * Usage: bun scripts/__check_cards.mjs [--update]
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const CARD = readFileSync(join(ROOT, 'src/components/ui/card.tsx'), 'utf8');
const CSS = readFileSync(join(ROOT, 'src/app/globals.css'), 'utf8');
const BASELINE_PATH = join(ROOT, 'scripts/card-baseline.json');
const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8'));

const problems = [];

/** The surface string, read from the file rather than restated, so the gate measures what ships. */
const surface = /const CARD_SURFACE =\s*'([^']+)'/.exec(CARD)?.[1];
if (surface === undefined) {
  problems.push('ui/card.tsx no longer declares CARD_SURFACE, so the card has no single source');
} else {
  for (const required of ['border-border', 'bg-card', 'shadow-[var(--shadow-hard)]']) {
    if (!surface.includes(required)) {
      problems.push(`CARD_SURFACE is missing ${required}`);
    }
  }
  // Topic 5 decided square corners; a rounded card is a different shape language, not a variant.
  if (/\brounded-(?!none\b)/.test(surface)) {
    problems.push('CARD_SURFACE carries a rounded corner, and topic 5 decided every corner square');
  }
  // Any shadow other than the decided one is a second depth language in the same surface.
  if (/\bshadow-(?:sm|md|lg|xl|2xl|inner|none)\b/.test(surface)) {
    problems.push('CARD_SURFACE carries a shadow other than --shadow-hard');
  }
}

// The offset is topic 6's token; the card reads it instead of deciding its own depth.
const hardShadow = /--shadow-hard:\s*([^;]+);/.exec(CSS)?.[1]?.trim();
if (hardShadow !== '4px 4px 0 var(--offset)') {
  problems.push(`--shadow-hard is "${hardShadow ?? 'missing'}", and topic 15 reads a 4px offset from it`);
}

// The header is the bar that names the block, and its rule is what separates it from the body.
const header = /function CardHeader[\s\S]*?className=\{cn\(\s*'([^']+)'/.exec(CARD)?.[1];
if (header === undefined) {
  problems.push('CardHeader no longer declares its own class string');
} else {
  for (const required of ['border-b', 'border-border']) {
    if (!header.includes(required)) problems.push(`CardHeader is missing ${required}, so the header has no rule`);
  }
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (full.endsWith('.tsx')) out.push(full);
  }
  return out;
}

const FILES = walk(join(ROOT, 'src')).map((file) => ({
  path: relative(ROOT, file).replaceAll('\\', '/'),
  source: readFileSync(file, 'utf8'),
}));

// A framed surface drawn by hand is a second card, whatever it is called. The baseline is the debt
// topic 16 owns: an untitled strip and two dashboard blocks whose form 14b already decided.
const HAND_FRAME = 'border-[3px] border-[var(--ink)] bg-card';
const framed = new Set(
  FILES.filter((file) => file.source.includes(HAND_FRAME)).map((file) => file.path)
);
for (const file of framed) {
  if (!(file in baseline.frames)) {
    problems.push(`${file} draws its own card frame (${HAND_FRAME}) instead of using Card`);
  }
}
for (const file of Object.keys(baseline.frames)) {
  if (!framed.has(file)) {
    problems.push(`${file} no longer draws its own frame; lower the baseline so it cannot come back`);
  }
}

// A surface carries at most three cards. Files still above the cap are the baseline, one per page.
const counts = new Map();
for (const file of FILES) {
  const count = (file.source.match(/<Card\b/g) ?? []).length;
  if (count > 0) counts.set(file.path, count);
}
for (const [file, count] of counts) {
  const recorded = baseline.cards[file];
  const allowed = recorded ?? 3;
  if (count > allowed) {
    problems.push(`${file} renders ${count} cards, above its allowed ${allowed}`);
  } else if (recorded !== undefined && count < recorded) {
    problems.push(`${file} renders ${count} cards where the baseline allows ${recorded}; lower the baseline`);
  }
}

if (process.argv.includes('--update')) {
  const next = {
    frames: Object.fromEntries([...framed].sort().map((file) => [file, baseline.frames[file] ?? 'record why'])),
    cards: Object.fromEntries([...counts].filter(([, n]) => n > 3).sort()),
  };
  await Bun.write(BASELINE_PATH, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`cards: baseline written with ${framed.size} hand frame(s), ${Object.keys(next.cards).length} over cap`);
  process.exit(0);
}

if (problems.length) {
  console.error(`cards: ${problems.length} problem(s)`);
  for (const problem of problems) console.error(`  - ${problem}`);
  console.error('\nDESIGN.md §1 row 15 is the source; change it first, then the card.');
  process.exit(1);
}

console.log(
  `cards: OK - surface, offset and header rule match topic 15; ${framed.size} frame(s) and ` +
    `${[...counts.values()].filter((n) => n > 3).length} surface(s) over cap remain in the baseline`
);
