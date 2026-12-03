#!/usr/bin/env bun
/**
 * Control-height gate: measures the two heights the panel carries while topic 7's 32px control is unapplied.
 *
 * WHY it exists under DESIGN-GATES 2b rather than as a failing gate: topic 7 decided a 32px control and the code
 * carries two heights (the shared field surface at 32 and the Input adapter plus nine native selects at 44). Which
 * one stands is queue row 30, and a gate over an open topic may not fail the build. What it CAN do is refuse a
 * THIRD height: the count is pinned, and a new control shape has to be added to the baseline deliberately.
 *
 * Usage: bun scripts/__check_control_height.mjs [--update]
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = resolve(process.env.HEIGHT_ROOT ?? process.cwd());
const BASELINE = resolve(ROOT, 'scripts', 'control-height-baseline.json');

function files(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) files(full, out);
    else if (/\.tsx?$/.test(entry)) out.push(full);
  }
  return out;
}

/** A hand-rolled control that states its own height instead of taking it from the shared surface. */
const FORTY = /\bh-11\b/;
const NOT_FORTY = /\bh-(?:5|6|7|8|9|10|12|13|14|16|20)\b/;
// A control that takes the shared surface states it through fieldClasses() and no longer carries the literal;
// the first version matched only the literal and so stopped seeing the very files the migration created (2026-12-03).
const FIELD_SHAPE = /border border-input|border-input|fieldClasses\(/;
const fourties = [];
const notForties = [];
const thirtyTwos = [];
for (const file of files(join(ROOT, 'src/components'))) {
  const source = readFileSync(file, 'utf8');
  const rel = relative(ROOT, file);
  if (FIELD_SHAPE.test(source) && FORTY.test(source)) fourties.push(rel);
  if (FIELD_SHAPE.test(source) && NOT_FORTY.test(source) && !FORTY.test(source)) notForties.push(rel);
  if (/FIELD_BASE/.test(source) || /fieldClasses\(/.test(source)) thirtyTwos.push(rel);
}

// The tokens are the thing design:decided pins, and nothing reads them: their values say 32 while every rendered
// height is 40, 36 or 44. Counting the consumers is the difference between a declared height and a taken one.
const CSS_SOURCE = readFileSync(join(ROOT, 'src/app/globals.css'), 'utf8');
const allSources = files(join(ROOT, 'src')).map((path) => readFileSync(path, 'utf8')).join('\n');
const consumers = (token) => [...allSources.matchAll(new RegExp('var\\(' + token + '\\)', 'g'))].length;
const rowHeight = consumers('--row-height');
const controlHeight = consumers('--control-height');
const unusedToken = !CSS_SOURCE.includes('var(--control-height')
  && !files(join(ROOT, 'src')).some((file) => readFileSync(file, 'utf8').includes('var(--control-height'));

const measured = { forty: [...new Set(fourties)].sort(), notForty: [...new Set(notForties)].sort(), thirtyTwo: [...new Set(thirtyTwos)].sort(), tokenUnused: unusedToken, rowHeightConsumers: rowHeight, controlHeightConsumers: controlHeight };
const problems = [];

if (process.argv.includes('--update')) {
  writeFileSync(BASELINE, JSON.stringify(measured, null, 2) + '\n');
  console.log('control height: baseline written with ' + measured.forty.length + ' control(s) at 44px');
  process.exit(0);
}

let baseline = null;
try { baseline = JSON.parse(readFileSync(BASELINE, 'utf8')); } catch { baseline = null; }
if (baseline === null) {
  console.error('control height: no baseline; run with --update once and review it');
  process.exit(1);
}
const grown = measured.forty.filter((file) => !baseline.forty.includes(file));
const grownOff = measured.notForty.filter((file) => !(baseline.notForty ?? []).includes(file));
if (grown.length > 0) {
  problems.push('a control at 44px that the baseline does not carry: ' + grown.slice(0, 5).join(', '));
}
// A control that states 32, 40 or 48 is the same defect in a different size, and the first version only knew
// h-11 — which an independent audit used to add an h-8 control that the gate never saw (2026-12-03).
if (grownOff.length > 0) {
  problems.push('a control that states its own height other than 44px, which the baseline does not carry: ' + grownOff.slice(0, 5).join(', '));
}
if (problems.length) {
  console.error('control height: ' + problems.length + ' problem(s)');
  for (const problem of problems) console.error('  - ' + problem);
  process.exit(1);
}
console.log('control height: OK - ' + measured.forty.length + ' control(s) at 44px and ' + measured.thirtyTwo.length +
  ' file(s) on the shared surface, which is the inconsistency queue row 30 asks about; the tokens that state 32 are read by ' +
  measured.rowHeightConsumers + ' (--row-height) and ' + measured.controlHeightConsumers + ' (--control-height) component(s), so the decision is declared and not taken');