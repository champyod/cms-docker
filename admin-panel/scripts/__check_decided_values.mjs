#!/usr/bin/env bun
/**
 * Decided-value gate.
 *
 * WHY this exists: the contrast gate proves a palette is legible, not that it is the palette the
 * owner chose. A drift of one hex keeps every ratio passing and silently replaces his decision,
 * which is exactly how an agent's invented values survived three sessions. This gate pins the
 * values recorded in DESIGN.md §1, so a decision cannot change without DESIGN.md changing too.
 *
 * Usage: bun scripts/__check_decided_values.mjs
 * Exit 0 when every decided value is still the decided value, 1 otherwise.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const CSS = readFileSync(join(ROOT, 'src/app/globals.css'), 'utf8');
const DESIGN = readFileSync(join(ROOT, 'DESIGN.md'), 'utf8');

/** The value each decision must hold, and the topic it came from. Only §1 may add a row here. */
const DECIDED = [
  // topic 1: the sand ground and its inks
  ['light ground', /:root,\s*\.light\s*\{[^}]*?--background:\s*(#[0-9a-f]{6})/i, 'ecebe6'],
  ['light ink', /:root,\s*\.light\s*\{[^}]*?--foreground:\s*(#[0-9a-f]{6})/i, '111111'],
  ['light muted ink', /:root,\s*\.light\s*\{[^}]*?--muted-foreground:\s*(#[0-9a-f]{6})/i, '5a5a5a'],
  ['dark ground', /\.dark\s*\{[^}]*?--background:\s*(#[0-9a-f]{6})/i, '1a1917'],
  ['dark ink', /\.dark\s*\{[^}]*?--foreground:\s*(#[0-9a-f]{6})/i, 'f5f5f5'],
  ['dark muted ink', /\.dark\s*\{[^}]*?--muted-foreground:\s*(#[0-9a-f]{6})/i, 'a0a0a0'],
  // topic 2: the one accent
  ['light accent', /:root,\s*\.light\s*\{[^}]*?--primary:\s*(#[0-9a-f]{6})/i, '7a2439'],
  ['dark accent', /\.dark\s*\{[^}]*?--primary:\s*(#[0-9a-f]{6})/i, 'f8acb7'],
  // topic 3 and 3b: cool slate light, maroon family dark, failed clear of the accent
  ['light success', /:root,\s*\.light\s*\{[^}]*?--success:\s*(#[0-9a-f]{6})/i, '2c6350'],
  ['light failed', /:root,\s*\.light\s*\{[^}]*?--destructive:\s*(#[0-9a-f]{6})/i, 'a83218'],
  ['dark success', /\.dark\s*\{[^}]*?--success:\s*(#[0-9a-f]{6})/i, 'a8d8bd'],
  ['dark failed', /\.dark\s*\{[^}]*?--destructive:\s*(#[0-9a-f]{6})/i, 'f5b9a4'],
  // topic 5: every corner square
  ['radius', /--radius:\s*([^;]+);/, '0px'],
  // topic 6: the offset carries its own weight per mode
  ['light offset', /:root,\s*\.light\s*\{[^}]*?--offset:\s*(#[0-9a-f]{6})/i, '111111'],
  ['dark offset', /\.dark\s*\{[^}]*?--offset:\s*(#[0-9a-f]{6})/i, '8a8a88'],
  // topic 7: dense
  ['row height', /--row-height:\s*(\d+px);/, '32px'],
  ['control height', /--control-height:\s*(\d+px);/, '32px'],
  // topic 9: one duration
  ['motion', /--motion-moderate:\s*(\d+ms);/, '240ms'],
];

const problems = [];
for (const [name, pattern, want] of DECIDED) {
  const found = CSS.match(pattern);
  if (!found) {
    problems.push(`${name}: not found in the stylesheet, so the decision is not applied`);
    continue;
  }
  // Compare the colour without its marker, so a `#` in the stylesheet is not a drift.
  const strip = (v) => v.trim().toLowerCase().replace(/^#/, '');
  if (strip(found[1]) !== strip(want)) {
    problems.push(`${name}: stylesheet has ${found[1]}, DESIGN.md decided ${want}`);
  }
}

// A decided topic must still be recorded, or the gate is pinning a memory rather than a decision.
for (const topic of ['Surfaces', 'Accent', 'Status colours']) {
  if (!DESIGN.includes(`| ${topic} |`)) {
    problems.push(`DESIGN.md no longer records ${topic}, yet the stylesheet still carries it`);
  }
}

if (problems.length) {
  console.error(`decided values: ${problems.length} problem(s)`);
  for (const p of problems) console.error(`  - ${p}`);
  console.error('\nChange DESIGN.md first, then the stylesheet. Never the reverse.');
  process.exit(1);
}
console.log(`decided values: OK - ${DECIDED.length} values still the decided ones`);
