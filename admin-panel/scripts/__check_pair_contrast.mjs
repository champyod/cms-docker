#!/usr/bin/env bun
/**
 * Pair-contrast gate.
 *
 * The token gate measures the pairs the palette declares. It cannot see a pair a COMPONENT assembles:
 * bg-primary-surface with text-primary-foreground is two tokens that each passed their own measurement and
 * drew white on a pale pink fill at 1.75:1, which was the default and destructive button invisible in light
 * mode. This gate reads the class strings in the primitive layer and measures the pairs a string puts together
 * in both modes: the resting pair, and the hover and active pairs that replace it while the pointer is on the
 * control. A tint such as bg-primary/10 is blended over the ground before it is measured.
 *
 * Usage: bun scripts/__check_pair_contrast.mjs
 * Exit 0 when every assembled pair clears 4.5:1 in every mode, 1 when it does not.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = resolve(process.env.PAIR_ROOT ?? process.cwd());
const CSS = readFileSync(join(ROOT, 'src/app/globals.css'), 'utf8');
const TEXT_MIN = 4.5;

function block(selectorRegex) {
  const m = selectorRegex.exec(CSS);
  if (!m) throw new Error('block not found: ' + selectorRegex);
  const body = CSS.slice(m.index + m[0].length, CSS.indexOf('}', m.index + m[0].length));
  const out = {};
  for (const [, name, value] of body.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)) out[name] = value.trim();
  return out;
}
const MODES = [
  ['light', block(/^:root,\s*\n\.light\s*\{/m)],
  ['dark', block(/^\.dark\s*\{/m)],
];

function rgbOf(value) {
  const hex = (value ?? '').trim();
  if (!/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(hex)) return null;
  const h = hex.length === 4 ? hex.slice(1).split('').map((c) => c + c).join('') : hex.slice(1);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}
function blend(fg, alpha, bg) {
  const a = rgbOf(fg); const b = rgbOf(bg);
  if (a === null || b === null) return null;
  const out = a.map((channel, index) => Math.round(channel * alpha + b[index] * (1 - alpha)));
  return '#' + out.map((c) => c.toString(16).padStart(2, '0')).join('');
}
function luminance(value) {
  const rgb = rgbOf(value);
  if (rgb === null) return null;
  const [r, g, b] = rgb.map((c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const x = luminance(a); const y = luminance(b);
  if (x === null || y === null) return null;
  const [hi, lo] = x >= y ? [x, y] : [y, x];
  return (hi + 0.05) / (lo + 0.05);
}
function valueOf(name, palette) {
  if (name === 'background' || name === 'transparent') return palette.background;
  return palette[name] ?? null;
}
function files(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) files(full, out);
    else if (/\.(tsx?)$/.test(entry)) out.push(full);
  }
  return out;
}

/** One class of one state: the utility, its token and its optional opacity. */
const utility = (state, kind) => new RegExp('\\b' + (state ? state + ':' : '') + kind + '-([a-z][a-z0-9-]*)(?:\\/(\\d+))?\\b');
const NAME = { bg: [utility('', 'bg'), utility('hover', 'bg'), utility('active', 'bg')], fg: [utility('', 'text'), utility('hover', 'text'), utility('active', 'text')] };
const STATES = [['resting', 0], ['hover', 1], ['active', 2]];

function matchOf(quoted, kind, stateIndex) {
  return quoted.match(NAME[kind][stateIndex]);
}
/** The running cascade: each state inherits the previous one, which is what replaces what on screen. */
function inherited(quoted, kind, stateIndex) {
  let found = null;
  for (let index = 0; index <= stateIndex; index += 1) {
    const match = matchOf(quoted, kind, index);
    if (match !== null) found = match;
  }
  return found;
}

const problems = [];
let pairs = 0;
for (const root of ['core', 'ui']) {
  for (const file of files(join(ROOT, 'src/components', root))) {
    const source = readFileSync(file, 'utf8');
    for (const [, quoted] of source.matchAll(/'([^']*)'/g)) {
      for (const [stateName, stateIndex] of STATES) {
        const bgMatch = inherited(quoted, 'bg', stateIndex);
        const fgMatch = inherited(quoted, 'fg', stateIndex);
        if (bgMatch === null || fgMatch === null) continue;
        // A state only counts when it changes one of the two; otherwise it is the resting pair again.
        if (stateIndex > 0 && !matchOf(quoted, 'bg', stateIndex) && !matchOf(quoted, 'fg', stateIndex)) continue;
        pairs += 1;
        for (const [mode, palette] of MODES) {
          const bgRaw = valueOf(bgMatch[1], palette); const fgRaw = valueOf(fgMatch[1], palette);
          if (bgRaw === null || fgRaw === null) continue;
          const bgAlpha = bgMatch[2] === undefined ? 1 : Number(bgMatch[2]) / 100;
          const fgAlpha = fgMatch[2] === undefined ? 1 : Number(fgMatch[2]) / 100;
          const bgValue = bgAlpha === 1 ? bgRaw : blend(bgRaw, bgAlpha, palette.background);
          const fgValue = fgAlpha === 1 ? fgRaw : blend(fgRaw, fgAlpha, bgValue);
          if (bgValue === null || fgValue === null) continue;
          const ratio = contrast(bgValue, fgValue);
          if (ratio !== null && ratio < TEXT_MIN) {
            problems.push(relative(ROOT, file) + ': bg-' + bgMatch[1] + (bgMatch[2] ? '/' + bgMatch[2] : '') + ' with text-' + fgMatch[1] + (fgMatch[2] ? '/' + fgMatch[2] : '') + ' measures ' + ratio.toFixed(2) + ':1 in ' + mode + ' (' + stateName + ')');
          }
        }
      }
    }
  }
}

if (problems.length) {
  console.error('pair contrast: ' + problems.length + ' pair(s) below ' + TEXT_MIN + ':1');
  for (const problem of [...new Set(problems)].slice(0, 20)) console.error('  - ' + problem);
  process.exit(1);
}
console.log('pair contrast: OK - ' + pairs + ' assembled pair(s) clear ' + TEXT_MIN + ':1 in both modes, resting and while hovered or pressed');