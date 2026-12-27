#!/usr/bin/env bun
/**
 * Contrast gate for the approved DESIGN.md token sheet.
 *
 * Measures every declared text pair against WCAG 2.2 1.4.3 (4.5:1) and every UI pair against
 * 1.4.11 (3:1), in light, dark and both high-contrast overrides. Translucent borders are
 * composited over their ground before measuring. Exit 0 when every pair passes.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const css = readFileSync(join(ROOT, 'src', 'app', 'globals.css'), 'utf8');
const problems: string[] = [];

function block(selector: RegExp): Record<string, string> {
  const match = selector.exec(css);
  if (match === null) {
    problems.push(`token block not found: ${selector}`);
    return {};
  }
  const start = match.index + match[0].length;
  const end = css.indexOf('}', start);
  const out: Record<string, string> = {};
  for (const [, name, value] of css.slice(start, end).matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)) {
    out[name] = value.trim();
  }
  return out;
}

const MODES = {
  light: block(/^:root,\s*\n\.light\s*\{/m),
  dark: block(/^\.dark\s*\{/m),
  'light-hc': { ...block(/^:root,\s*\n\.light\s*\{/m), ...block(/^\.high-contrast\s*\{/m) },
  'dark-hc': { ...block(/^\.dark\s*\{/m), ...block(/^\.dark\.high-contrast\s*\{/m) },
} as const;

type Rgb = readonly [number, number, number];

function parseColor(value: string): { rgb: Rgb; alpha: number } | null {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value);
  if (hex !== null) {
    const raw = hex[1].length === 3 ? hex[1].split('').map((c) => c + c).join('') : hex[1];
    return { rgb: [0, 2, 4].map((i) => parseInt(raw.slice(i, i + 2), 16)) as unknown as Rgb, alpha: 1 };
  }
  const rgba = /^rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)(?:\s*,\s*([0-9.]+))?\s*\)$/i.exec(value);
  if (rgba !== null) {
    return {
      rgb: [Number(rgba[1]), Number(rgba[2]), Number(rgba[3])],
      alpha: rgba[4] === undefined ? 1 : Number(rgba[4]),
    };
  }
  return null;
}

function composite(fg: { rgb: Rgb; alpha: number }, bg: Rgb): Rgb {
  return fg.rgb.map((channel, index) => channel * fg.alpha + bg[index] * (1 - fg.alpha)) as unknown as Rgb;
}

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(fgValue: string, bgValue: string): number | null {
  const fg = parseColor(fgValue);
  const bg = parseColor(bgValue);
  if (fg === null || bg === null) return null;
  const bgSolid = composite(bg, [255, 255, 255]);
  const fgSolid = composite(fg, bgSolid);
  const x = luminance(fgSolid);
  const y = luminance(bgSolid);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

interface Pair {
  readonly fg: string;
  readonly bg: string;
  readonly min: number;
}

const TEXT_PAIRS: readonly Pair[] = [
  { fg: 'foreground', bg: 'background', min: 4.5 },
  { fg: 'foreground', bg: 'card', min: 4.5 },
  { fg: 'foreground', bg: 'popover', min: 4.5 },
  { fg: 'foreground', bg: 'secondary', min: 4.5 },
  { fg: 'foreground', bg: 'muted', min: 4.5 },
  { fg: 'card-foreground', bg: 'card', min: 4.5 },
  { fg: 'popover-foreground', bg: 'popover', min: 4.5 },
  { fg: 'secondary-foreground', bg: 'secondary', min: 4.5 },
  { fg: 'muted-foreground', bg: 'background', min: 4.5 },
  { fg: 'muted-foreground', bg: 'card', min: 4.5 },
  { fg: 'muted-foreground', bg: 'secondary', min: 4.5 },
  { fg: 'muted-foreground', bg: 'muted', min: 4.5 },
  { fg: 'primary', bg: 'background', min: 4.5 },
  { fg: 'primary', bg: 'card', min: 4.5 },
  { fg: 'primary', bg: 'secondary', min: 4.5 },
  { fg: 'primary', bg: 'muted', min: 4.5 },
  { fg: 'primary-foreground', bg: 'primary', min: 4.5 },
  { fg: 'accent-foreground', bg: 'accent', min: 4.5 },
  { fg: 'destructive', bg: 'background', min: 4.5 },
  { fg: 'destructive', bg: 'card', min: 4.5 },
  { fg: 'destructive', bg: 'secondary', min: 4.5 },
  { fg: 'destructive', bg: 'muted', min: 4.5 },
  { fg: 'success', bg: 'background', min: 4.5 },
  { fg: 'success', bg: 'card', min: 4.5 },
  { fg: 'success', bg: 'secondary', min: 4.5 },
  { fg: 'success', bg: 'muted', min: 4.5 },
  { fg: 'warning', bg: 'background', min: 4.5 },
  { fg: 'warning', bg: 'card', min: 4.5 },
  { fg: 'warning', bg: 'secondary', min: 4.5 },
  { fg: 'warning', bg: 'muted', min: 4.5 },
  { fg: 'info', bg: 'background', min: 4.5 },
  { fg: 'info', bg: 'card', min: 4.5 },
  { fg: 'info', bg: 'secondary', min: 4.5 },
  { fg: 'info', bg: 'muted', min: 4.5 },
  { fg: 'destructive-foreground', bg: 'destructive', min: 4.5 },
  { fg: 'success-foreground', bg: 'success', min: 4.5 },
  { fg: 'warning-foreground', bg: 'warning', min: 4.5 },
  { fg: 'info-foreground', bg: 'info', min: 4.5 },
  { fg: 'primary-surface-foreground', bg: 'primary-surface', min: 4.5 },
  { fg: 'destructive-surface-foreground', bg: 'destructive-surface', min: 4.5 },
  { fg: 'success-surface-foreground', bg: 'success-surface', min: 4.5 },
  { fg: 'warning-surface-foreground', bg: 'warning-surface', min: 4.5 },
  { fg: 'info-surface-foreground', bg: 'info-surface', min: 4.5 },
];

const UI_PAIRS: readonly Pair[] = [
  { fg: 'border', bg: 'background', min: 3 },
  { fg: 'border', bg: 'card', min: 3 },
  { fg: 'input', bg: 'background', min: 3 },
  { fg: 'input', bg: 'card', min: 3 },
  { fg: 'ring', bg: 'background', min: 3 },
  { fg: 'ring', bg: 'card', min: 3 },
  { fg: 'primary', bg: 'background', min: 3 },
  { fg: 'offset', bg: 'background', min: 3 },
  { fg: 'offset', bg: 'card', min: 3 },
];

let measured = 0;

for (const [mode, palette] of Object.entries(MODES)) {
  for (const pair of [...TEXT_PAIRS, ...UI_PAIRS]) {
    const fg = palette[pair.fg];
    const bg = palette[pair.bg];
    if (fg === undefined || bg === undefined) {
      problems.push(`${mode}: missing token for ${pair.fg} on ${pair.bg}`);
      continue;
    }
    const value = ratio(fg, bg);
    if (value === null) {
      problems.push(`${mode}: cannot parse ${pair.fg}=${fg} or ${pair.bg}=${bg}`);
      continue;
    }
    measured += 1;
    if (value + 1e-9 < pair.min) {
      problems.push(`${mode}: ${pair.fg} on ${pair.bg} = ${value.toFixed(2)}:1, below ${pair.min}:1`);
    }
  }
}

if (problems.length > 0) {
  for (const problem of problems) console.log(`FAIL ${problem}`);
  console.log(`\n${problems.length} contrast defect(s)`);
  process.exit(1);
}

console.log(`PASS contrast: ${measured} pairs measured across light, dark and high contrast`);
console.log('text minimum 4.5:1, UI minimum 3:1 (WCAG 2.2 1.4.3 and 1.4.11)');
