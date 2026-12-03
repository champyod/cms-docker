#!/usr/bin/env bun
/**
 * Pair-contrast gate.
 *
 * The token gate measures the pairs the palette declares. It cannot see a pair a COMPONENT assembles:
 * bg-primary-surface with text-primary-foreground is two tokens that each passed their own measurement and
 * drew white on a pale pink fill at 1.75:1, which was the default and destructive button invisible in light
 * mode. This gate reads the class strings in the primitive layer, resolves the background and the text a
 * string puts together in its resting, hover and active states, and measures each pair in both modes.
 *
 * Tokens are read per class, not per string: a string carries a size (text-xs) beside a colour
 * (text-muted-foreground), and a hovered utility (hover:bg-accent) beside the resting one. Both quote styles
 * count, because a JSX className written with double quotes is where the section card's count chip lived.
 *
 * Usage: bun scripts/__check_pair_contrast.mjs
 * Exit 0 when every assembled pair clears 4.5:1 in every mode and state, 1 when it does not.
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

/** One class, split into its state prefix and the utility it applies. */
const CLASS = /^(?:(hover|focus|active|disabled|group-hover|focus-visible|data-\\[.*?\\]):)?(bg|text)-([a-z][a-z0-9-]*)(?:\/(\d+))?$/;
const STATE_OF = { '': 'resting', hover: 'hover', active: 'active' };

/** The colour a state resolves to: its own class if it has one, otherwise the state before it. */
function resolveState(classes, kind, stateName, palettes) {
  const order = ['resting', 'hover', 'active'];
  const limit = order.indexOf(stateName);
  let found = null;
  for (let index = 0; index <= limit; index += 1) {
    for (const token of classes) {
      const match = CLASS.exec(token);
      if (match === null || match[2] !== kind) continue;
      if (STATE_OF[match[1] ?? ''] !== order[index]) continue;
      const name = match[3];
      const resolved = palettes.some((palette) => valueOf(name, palette) !== null);
      if (resolved) found = match;
    }
  }
  return found;
}
function changedIn(classes, kind, stateName) {
  return classes.some((token) => {
    const match = CLASS.exec(token);
    return match !== null && match[2] === kind && STATE_OF[match[1] ?? ''] === stateName;
  });
}

const problems = [];
let pairs = 0;
// The gate's own scope is the primitive layer, where a pairing is a decision. PAIR_SCOPE=all widens it to
// every component, which is how the wider claim is measured rather than assumed.
const SCOPE = process.env.PAIR_SCOPE === 'all' ? ['components'] : ['components/core', 'components/ui'];
for (const root of SCOPE) {
  for (const file of files(join(ROOT, 'src', root))) {
    const source = readFileSync(file, 'utf8');
    // Backtick literals are the same class string in a different spelling; the first version read only the two
    // quote styles and an independent audit put a 1.42:1 pair in a template literal (2026-12-03).
    const strings = [...source.matchAll(/'([^']*)'/g), ...source.matchAll(/"([^"]*)"/g), ...source.matchAll(/`([^`$]*)`/g)];
    // A pair assembled through cn(NAME_A, active && NAME_B) never appears in one literal. The constants are read
    // for simple declarations and the call's arguments are joined, so the assembled element is measured too.
    const constants = new Map();
    for (const [, name, value] of source.matchAll(/const\s+([A-Za-z0-9_]+)\s*=\s*'([^']*)'/g)) constants.set(name, value);
    for (const [, name, value] of source.matchAll(/const\s+([A-Za-z0-9_]+)\s*=\s*"([^"]*)"/g)) constants.set(name, value);
    const assembled = [];
    for (const match of source.matchAll(/\b(?:cn|cx|clsx)\s*\(([^)]*)\)/g)) {
      const args = match[1] ?? '';
      const text = [...args.matchAll(/([A-Za-z0-9_]+)|'([^']*)'|"([^"]*)"/g)]
        .map((arg) => arg[2] ?? arg[3] ?? constants.get(arg[1] ?? '') ?? '')
        .join(' ');
      if (text.trim() !== '') assembled.push(text);
    }
    const all = [...strings.map((entry) => entry[1]), ...assembled];
    for (const quoted of all) {
      const classes = quoted.split(/\s+/).filter((token) => token.length > 0);
      const palettes = MODES.map(([, palette]) => palette);
      for (const stateName of ['resting', 'hover', 'active']) {
        const bgMatch = resolveState(classes, 'bg', stateName, palettes);
        const fgMatch = resolveState(classes, 'text', stateName, palettes);
        if (bgMatch === null || fgMatch === null) continue;
        if (stateName !== 'resting' && !changedIn(classes, 'bg', stateName) && !changedIn(classes, 'text', stateName)) continue;
        pairs += 1;
        for (const [mode, palette] of MODES) {
          const bgRaw = valueOf(bgMatch[3], palette); const fgRaw = valueOf(fgMatch[3], palette);
          if (bgRaw === null || fgRaw === null) continue;
          const bgAlpha = bgMatch[4] === undefined ? 1 : Number(bgMatch[4]) / 100;
          const fgAlpha = fgMatch[4] === undefined ? 1 : Number(fgMatch[4]) / 100;
          const bgValue = bgAlpha === 1 ? bgRaw : blend(bgRaw, bgAlpha, palette.background);
          const fgValue = fgAlpha === 1 ? fgRaw : blend(fgRaw, fgAlpha, bgValue);
          if (bgValue === null || fgValue === null) continue;
          const ratio = contrast(bgValue, fgValue);
          if (ratio !== null && ratio < TEXT_MIN) {
            problems.push(relative(ROOT, file) + ': bg-' + bgMatch[3] + ' with text-' + fgMatch[3] + ' measures ' + ratio.toFixed(2) + ':1 in ' + mode + ' (' + stateName + ')');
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