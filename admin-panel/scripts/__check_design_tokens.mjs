#!/usr/bin/env bun
/**
 * Design-token gate.
 *
 * The token block in src/app/globals.css is the contract decided in
 * admin-panel/DESIGN-PREFERENCE.md. This gate measures that contract instead of trusting it:
 * every text pair must reach 4.5:1, every graphic pair 3:1 (WCAG 1.4.3 and 1.4.11), the type
 * scale must be topic 4's major third, and the radius scale must be square (topic 5).
 *
 * Usage: bun scripts/__check_design_tokens.mjs [path-to-css]
 * Exit 0 when the contract holds, 1 when it does not, with one line per violation.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const CSS_PATH = resolve(process.argv[2] ?? 'src/app/globals.css');
const TEXT_MIN = 4.5;
const GRAPHIC_MIN = 3;

const css = readFileSync(CSS_PATH, 'utf8');

/** Pull `--name: value;` pairs out of one top-level rule whose selector list matches. */
function block(selectorRegex) {
  const m = selectorRegex.exec(css);
  if (!m) throw new Error(`block not found: ${selectorRegex}`);
  const body = css.slice(m.index + m[0].length, css.indexOf('}', m.index + m[0].length));
  const out = {};
  for (const [, name, value] of body.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)) out[name] = value.trim();
  return out;
}

const light = block(/^:root,\s*\n\.light\s*\{/m);
const dark = block(/^\.dark\s*\{/m);
// High contrast is an override layer, so a mode is its base block plus the overrides on top. It is
// measured like any other mode: a palette nobody measures is a palette nobody can claim.
const highContrast = { ...light, ...block(/^\.high-contrast\s*\{/m) };
const darkHighContrast = { ...dark, ...block(/^\.dark\.high-contrast\s*\{/m) };
const MODES = [
  ['light', light],
  ['dark', dark],
  ['high-contrast', highContrast],
  ['dark high-contrast', darkHighContrast],
];

/** sRGB relative luminance for #rgb/#rrggbb; oklch() is not accepted here by design. */
function luminance(value) {
  const hex = value.trim();
  if (!/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(hex)) {
    throw new Error(`not a hex colour: ${value} (the gate only measures values it can prove)`);
  }
  const h = hex.length === 4 ? hex.slice(1).split('').map((c) => c + c).join('') : hex.slice(1);
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

const TEXT_PAIRS = [
  ['foreground', 'background'],
  ['card-foreground', 'card'],
  ['popover-foreground', 'popover'],
  ['muted-foreground', 'background'],
  ['muted-foreground', 'muted'],
  ['primary-foreground', 'primary'],
  ['primary-surface-foreground', 'primary-surface'],
  ['secondary-foreground', 'secondary'],
  ['accent-foreground', 'accent'],
  ['destructive-foreground', 'destructive'],
  ['destructive-surface-foreground', 'destructive-surface'],
  ['success-foreground', 'success'],
  ['success-surface-foreground', 'success-surface'],
  ['warning-foreground', 'warning'],
  ['warning-surface-foreground', 'warning-surface'],
  ['info-foreground', 'info'],
  ['info-surface-foreground', 'info-surface'],
];

const GRAPHIC_PAIRS = [
  ['primary', 'background'],
  ['ring', 'background'],
  ['success', 'background'],
  ['warning', 'background'],
  ['info', 'background'],
  ['destructive', 'background'],
];

const REQUIRED = [
  'background', 'foreground', 'card', 'card-foreground', 'popover', 'popover-foreground',
  'primary', 'primary-foreground', 'secondary', 'secondary-foreground', 'muted',
  'muted-foreground', 'accent', 'accent-foreground', 'destructive', 'destructive-foreground',
  'success', 'success-foreground', 'warning', 'warning-foreground', 'info', 'info-foreground',
  'border', 'input', 'ring', 'motion-fast', 'motion-moderate', 'motion-slow', 'ease-standard',
];

// The type ladder lives on Tailwind's own step names, in rem, so the reader's text-size preference
// reaches every size. Topic 4 (2026-11-27, re-affirmed 2026-11-29) is a major third on a 16px base,
// measured in px at a 16px root: label 10.2, meta 12.8, body 16, lead 20, section 25, page 39.1.
const TYPE_CHAIN = { xs: 10.2, sm: 12.8, base: 16, lg: 20, xl: 25, '2xl': 39.1 };
const TYPE_STEPS = new Set(Object.keys(TYPE_CHAIN));
const RADIUS_ALLOWED = new Set(['0px', '2px', '4px', '9999px']);

const problems = [];
const lines = [];

for (const [mode, tokens] of MODES) {
  for (const name of REQUIRED) {
    if (!(name in tokens)) problems.push(`${mode}: token --${name} is missing`);
  }
  for (const [fg, bg] of TEXT_PAIRS) {
    if (!(fg in tokens) || !(bg in tokens)) continue;
    const c = contrast(tokens[fg], tokens[bg]);
    lines.push(`${mode} text  ${fg} on ${bg}: ${c.toFixed(2)}:1`);
    if (c < TEXT_MIN) problems.push(`${mode}: ${fg} on ${bg} measures ${c.toFixed(2)}:1, below ${TEXT_MIN}:1`);
  }
  for (const [fg, bg] of GRAPHIC_PAIRS) {
    if (!(fg in tokens) || !(bg in tokens)) continue;
    const c = contrast(tokens[fg], tokens[bg]);
    lines.push(`${mode} graphic ${fg} on ${bg}: ${c.toFixed(2)}:1`);
    if (c < GRAPHIC_MIN) problems.push(`${mode}: ${fg} on ${bg} measures ${c.toFixed(2)}:1, below ${GRAPHIC_MIN}:1 for a graphic`);
  }
}

const theme = block(/^@theme inline\s*\{/m);
for (const [step, expected] of Object.entries(TYPE_CHAIN)) {
  const value = theme[`text-${step}`];
  if (!value) {
    problems.push(`@theme: --text-${step} is missing, so text-${step} would fall back to Tailwind's default`);
    continue;
  }
  if (!value.endsWith('rem')) {
    problems.push(`@theme: --text-${step} is ${value}, a fixed unit does not follow the text-size preference`);
    continue;
  }
  const px = Number.parseFloat(value) * 16;
  if (Math.abs(px - expected) > 0.02) {
    problems.push(`@theme: --text-${step} is ${value} (${px.toFixed(2)}px at a 16px root), the 12 x 1.2 chain gives ${expected}px`);
  }
  lines.push(`type  text-${step}: ${value} (${px.toFixed(2)}px)`);
}
for (const name of Object.keys(theme)) {
  if (name.startsWith('text-') && !TYPE_STEPS.has(name.slice(5)) && !name.endsWith('--line-height')) {
    problems.push(`@theme: --${name} is a seventh type step; the ladder has six`);
  }
}

for (const [, name, value] of css.matchAll(/--(radius(?:-[a-z0-9]+)?):\s*([^;]+);/g)) {
  const v = value.trim();
  if (RADIUS_ALLOWED.has(v) || v.startsWith('calc')) continue;
  problems.push(`radius: --${name} is ${v}; Carbon's scale allows only ${[...RADIUS_ALLOWED].join(', ')}`);
}

// One colour, one job. Five roles carry a hue, and two of them sharing a hue means a reader cannot
// tell an action from a warning except by reading the word (decided 2026-11-26: each job gets its
// own hue, so the rule is checked rather than remembered).
const HUE_ROLES = ['primary-surface', 'warning-surface', 'success-surface', 'destructive-surface', 'info-surface'];
const HUE_MIN = 25;
function hueOf(hex) {
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max === min) return 0;
  const d = max - min;
  const hh = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return ((hh * 60) + 360) % 360;
}
for (const [mode, tokens] of MODES) {
  const present = HUE_ROLES.filter((role) => /^#[0-9a-f]{6}$/i.test(tokens[role] ?? ''));
  for (let i = 0; i < present.length; i += 1) {
    for (let j = i + 1; j < present.length; j += 1) {
      const a = hueOf(tokens[present[i]]);
      const b = hueOf(tokens[present[j]]);
      const gap = Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
      lines.push(`${mode} hue  ${present[i]} vs ${present[j]}: ${gap.toFixed(0)}deg`);
      if (gap < HUE_MIN) {
        problems.push(`${mode}: ${present[i]} and ${present[j]} are ${gap.toFixed(0)}deg apart, below ${HUE_MIN}deg - two jobs share one hue`);
      }
    }
  }
}

if (process.env.DESIGN_GATE_VERBOSE) console.log(lines.join('\n'));

if (problems.length) {
  console.error(`design tokens: ${problems.length} problem(s) in ${CSS_PATH}`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`design tokens: OK - ${lines.length} measured pairs, ${Object.keys(TYPE_CHAIN).length} type steps, radius scale clean`);
