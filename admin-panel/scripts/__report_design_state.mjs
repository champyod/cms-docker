#!/usr/bin/env bun
/**
 * Report what the undecided design topics currently measure.
 *
 * WHY this exists and is not a gate: DESIGN.md holds only the owner's decisions and starts empty,
 * so ten of the eleven design checks measure a topic he has not chosen. Running them as gates made
 * a build fail for not matching a rule nobody made, and the natural repair was to weaken the check:
 * that is exactly how an agent's invented design survived three sessions as if it were law.
 *
 * So they still run, because a measurement is how a topic's options get their numbers and how the
 * cost of an undecided surface stays visible. They just cannot fail anything.
 *
 * Usage: bun scripts/__report_design_state.mjs
 * Exit 0 always. A measurement that cannot run is reported as such, never as a pass.
 */
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');

/** Gates over a topic DESIGN.md has not decided. Order matches DESIGN-GATES.md. */
const MEASUREMENTS = [
  ['type and radius ladder', 'scripts/__check_design_tokens.mjs'],
  ['focus ring and style usage', 'scripts/__check_style_usage.mjs'],
  ['status colour', 'scripts/__check_status_colour.mjs'],
  ['mode coverage', 'scripts/__check_page_modes.mjs'],
  ['palette use in primitives', 'scripts/__check_token_coverage.mjs'],
  ['raw controls', 'scripts/__check_raw_controls.mjs'],
  ['page archetypes', 'scripts/__check_page_archetypes.mjs'],
  ['per-page modes', 'scripts/__check_page_modes_per_page.mjs'],
  ['page inventory', 'scripts/__check_page_inventory.mjs'],
  ['type weight rank', 'scripts/__check_type_rank.mjs'],
];

console.log('design state: undecided topics, measured but not enforced\n');

let reported = 0;
for (const [label, script] of MEASUREMENTS) {
  const run = spawnSync('bun', [script], { cwd: ROOT, encoding: 'utf8' });
  const text = `${run.stdout ?? ''}${run.stderr ?? ''}`;
  // The first line of each script's output is its own summary; that is the measurement.
  const summary = text.split('\n').map((line) => line.trim()).find((line) => line.length > 0);
  if (summary === undefined) {
    // A script that printed nothing did not measure anything, and must not read as a pass.
    console.log(`  ${label.padEnd(28)} (no measurement produced)`);
    continue;
  }
  const state = run.status === 0 ? 'holds as written' : 'does not match';
  console.log(`  ${label.padEnd(28)} ${state}: ${summary}`);
  reported += 1;
}

console.log(`\n${reported} of ${MEASUREMENTS.length} measurements reported.`);
console.log('An undecided topic is decided in DESIGN.md, never by satisfying a measurement.');
