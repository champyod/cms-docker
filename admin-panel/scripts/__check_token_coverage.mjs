#!/usr/bin/env bun
/**
 * Token-coverage gate.
 *
 * The chain that lets a page claim to be measured in four modes is:
 *   tokens are measured in every mode  ->  primitives use only measured tokens  ->  pages use only primitives.
 * The first link is the token gate, the third is the mode-readiness gate. This is the second: a
 * colour utility naming a token that does not exist, or a raw palette class inside a primitive,
 * silently escapes every measurement because there is nothing to measure.
 *
 * Usage: bun scripts/__check_token_coverage.mjs [--root <dir>]
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = resolve(process.env.COVERAGE_ROOT ?? process.cwd());
const CSS = readFileSync(join(ROOT, 'src/app/globals.css'), 'utf8');
// Both halves of the primitive layer: core re-exports and wraps the adapters in ui/, and a colour utility
// can live in either. Scanning only core left bg-destructive-surface in ui/button.tsx outside the gate's
// view, which is why an invisible destructive button shipped.
const CORE = join(ROOT, 'src/components/core');
const ADAPTERS = join(ROOT, 'src/components/ui');

/** Colour utilities Tailwind generates from a token: bg-<token>, text-<token>, border-<token>, ... */
// A bracket after the prefix is a value the component computes (`outline-[length:var(..)]`), not a
// colour name, and `outline-offset-2` / `outline-none` are geometry and behaviour.
const COLOUR_UTILITY = /\b(?:bg|text|border|ring|fill|stroke|from|via|to|outline|divide|accent|caret|decoration)-(?!\[|offset-|none\b|width\b)([a-z][a-z0-9-]*)\b/g;
/** Classes that are structure or state, not colour, and share the same prefix space. */
const NOT_A_TOKEN = new Set([
  'left', 'right', 'center', 'justify', 'start', 'end', 'top', 'bottom', 'baseline', 'middle',
  'wrap', 'nowrap', 'balance', 'pretty', 'ellipsis', 'clip', 'xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl',
  'none', 'auto', 'inherit', 'current', 'transparent', 'white', 'black', 'full', 'min', 'max', 'fit',
  'hidden', 'solid', 'dashed', 'dotted', 'double', 'collapse', 'separate', 'spacing', 'offset',
  'shadow', 'opacity', 'blur', 'b', 't', 'l', 'r', 'x', 'y', 's', 'e', '0', '1', '2', '4', '8',
  'open', 'closed', 'first', 'last', 'odd', 'even', 'in', 'out', 'placeholder', 'selection',
  'offset', 'reveal', 'inherit-colour', 'color',
]);
const PALETTE = /^(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}$/;

/** Every `--name:` the stylesheet defines, in any block. */
const DEFINED = new Set([...CSS.matchAll(/--([a-z0-9-]+):/g)].map((m) => m[1]));

function files(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) files(full, out);
    else if (/\.(tsx?|mjs)$/.test(entry)) out.push(full);
  }
  return out;
}

const problems = [];
let checked = 0;

// A size must name a step of the one ladder. `text-[13px]` and `text-3xl` are the two
// ways to leave it: one writes a number, the other reaches past the sixth step into Tailwind's
// defaults. The baseline is zero: nothing is set outside the six steps, above or below. The four that
// were left were each answered rather than exempted, a gauge value and a status heading onto the
// ladder and a decorative 404 numeral deleted, because a watermark carries no data.
const OFF_LADDER = /text-(?:\[[0-9.]+(?:px|rem)\]|(?:3xl|4xl|5xl|6xl|7xl|8xl|9xl))/g;
const LADDER_BASELINE = 0;

for (const file of [...files(CORE), ...files(ADAPTERS)]) {
  const source = readFileSync(file, 'utf8');
  // An arbitrary value is still a colour: bg-[#7a2439] reaches the same pixels a token would, and the first
  // version of this gate excluded every bracketed value, which an independent audit used to slip past it.
  const ARBITRARY_COLOUR = /\b(?:bg|text|border|ring|fill|stroke|from|via|to|outline)-\[(?:#[0-9a-f]{3,8}|rgba?\([^\]]*\)|hsla?\([^\]]*\))\]/gi;
  for (const match of source.matchAll(ARBITRARY_COLOUR)) {
    problems.push(relative(ROOT, file) + ': "' + match[0] + '" is a hard-coded colour; a primitive must use a token');
  }
for (const [, token] of source.matchAll(COLOUR_UTILITY)) {
    if (NOT_A_TOKEN.has(token) || /^[a-z]?-?\d/.test(token)) continue;
    if (/^(?:offset|opacity|shadow|blur)-?\d/.test(token)) continue;
    // `text-page` is a type step, not a colour: the scale lives in --text-<name>.
    if (DEFINED.has(`text-${token}`) && !DEFINED.has(token)) continue;
    checked += 1;
    if (PALETTE.test(token)) {
      problems.push(`${relative(ROOT, file)}: "${token}" is a palette colour; a primitive must use a token`);
      continue;
    }
    // A utility is emitted only when the theme map registers `--color-<name>`; a palette token of the same
    // name (`--destructive-surface`) is a VALUE, not a colour, and using it alone emits no CSS at all. The
    // gate asked for "a token the stylesheet defines" until 2026-12-03, which is why bg-destructive-surface
    // passed here while the destructive button drew white on the page ground.
    if (!DEFINED.has(`color-${token}`)) {
      problems.push(`${relative(ROOT, file)}: "${token}" has no --color-${token} registration, so the class emits nothing`);
    }
  }
}

const offLadder = [];
for (const file of files(join(ROOT, 'src'))) {
  const source = readFileSync(file, 'utf8');
  for (const [hit] of source.matchAll(OFF_LADDER)) {
    offLadder.push(`${relative(ROOT, file)}: ${hit}`);
  }
}
if (offLadder.length > LADDER_BASELINE) {
  problems.push(`type ladder: ${offLadder.length} sizes off the ladder, baseline is ${LADDER_BASELINE}`);
  for (const hit of offLadder.slice(0, 10)) problems.push(`  ${hit}`);
} else if (offLadder.length < LADDER_BASELINE) {
  console.log(`type ladder: ${offLadder.length} off the ladder, baseline ${LADDER_BASELINE} may be lowered to ${offLadder.length}`);
}

if (problems.length) {
  console.error(`token coverage: ${problems.length} problem(s) across the primitives`);
  for (const problem of [...new Set(problems)].slice(0, 20)) console.error(`  - ${problem}`);
  process.exit(1);
}

console.log(`token coverage: OK - ${checked} colour utilities across the primitives name defined tokens`);