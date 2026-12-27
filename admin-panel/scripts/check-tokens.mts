#!/usr/bin/env bun
/**
 * Design-token gate for DESIGN.md rows 1-9, 29-31, 37, 39-43.
 *
 * Checks the approved palette values, refuses untokenized colour literals, raw corner radii,
 * off-ladder spacing and type sizes, Tailwind palette utilities, retired motion utilities and
 * the named off-ladder magic values. Exit 0 when clean, 1 with every violation listed.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const SRC = join(ROOT, 'src');
const CSS_PATH = join(SRC, 'app', 'globals.css');
const css = readFileSync(CSS_PATH, 'utf8');
const problems: string[] = [];

function block(selector: RegExp): Record<string, string> {
  const match = selector.exec(css);
  if (match === null) {
    problems.push(`globals.css: token block ${selector} not found`);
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

const LIGHT = block(/^:root,\s*\n\.light\s*\{/m);
const DARK = block(/^\.dark\s*\{/m);
const HIGH = block(/^\.high-contrast\s*\{/m);
const DARK_HIGH = block(/^\.dark\.high-contrast\s*\{/m);

const REQUIRED_LIGHT = [
  'background', 'foreground', 'muted-foreground', 'card', 'card-foreground', 'popover',
  'popover-foreground', 'secondary', 'secondary-foreground', 'muted', 'primary', 'primary-foreground',
  'primary-surface', 'primary-surface-foreground', 'accent', 'accent-foreground', 'destructive',
  'destructive-foreground', 'destructive-surface', 'destructive-surface-foreground', 'success',
  'success-foreground', 'success-surface', 'success-surface-foreground', 'warning', 'warning-foreground',
  'warning-surface', 'warning-surface-foreground', 'info', 'info-foreground', 'info-surface',
  'info-surface-foreground', 'border', 'input', 'ring', 'offset', 'motion-fast', 'motion-moderate',
  'motion-slow', 'ease-standard', 'radius', 'ink', 'stroke', 'shadow-hard', 'space-1', 'space-2',
  'space-3', 'space-4', 'space-6', 'space-8', 'row-height', 'control-height', 'row-pad-y', 'row-pad-x',
  'row-gap', 'press', 'focus-ring-width',
];
const REQUIRED_DARK = REQUIRED_LIGHT.filter((name) => !name.startsWith('space-') && !name.startsWith('row-') && name !== 'press' && name !== 'focus-ring-width');

for (const name of REQUIRED_LIGHT) {
  if (!(name in LIGHT)) problems.push(`light tokens: missing --${name}`);
}
for (const name of REQUIRED_DARK) {
  if (!(name in DARK)) problems.push(`dark tokens: missing --${name}`);
}

const APPROVED_LIGHT: Record<string, string> = {
  background: '#ecebe6', foreground: '#111111', 'muted-foreground': '#5a5a5a', primary: '#7a2439',
  'primary-foreground': '#ffffff', destructive: '#a83218', success: '#2c6350', warning: '#7d5a1e',
  info: '#2d4f6e', border: '#111111', offset: '#111111', radius: '0px', 'motion-moderate': '240ms',
  'ease-standard': 'cubic-bezier(0.2, 0, 0.38, 0.9)', 'secondary': '#e3e2dc', muted: '#e3e2dc',
};
const APPROVED_DARK: Record<string, string> = {
  background: '#1a1917', foreground: '#f5f5f5', 'muted-foreground': '#a0a0a0', primary: '#f8acb7',
  'primary-foreground': '#111111', destructive: '#f5b9a4', success: '#a8d8bd', warning: '#e8c47a',
  info: '#a8c8e8', border: 'rgba(255, 255, 255, 0.45)', offset: '#8a8a88', radius: '0px',
  'motion-moderate': '240ms', 'ease-standard': 'cubic-bezier(0.2, 0, 0.38, 0.9)',
  secondary: '#232322', muted: '#232322',
};
for (const [name, value] of Object.entries(APPROVED_LIGHT)) {
  if (LIGHT[name] !== value) problems.push(`light --${name}: ${LIGHT[name] ?? 'missing'} is not ${value}`);
}
for (const [name, value] of Object.entries(APPROVED_DARK)) {
  if (DARK[name] !== value) problems.push(`dark --${name}: ${DARK[name] ?? 'missing'} is not ${value}`);
}
const APPROVED_HIGH: Record<string, string> = {
  foreground: '#000000', primary: '#5c1830', destructive: '#7a2010', success: '#1f4a39',
  warning: '#5c4416', info: '#213b52', border: '#000000', offset: '#000000',
};
for (const [name, value] of Object.entries(APPROVED_HIGH)) {
  if (HIGH[name] !== value) problems.push(`high-contrast --${name}: ${HIGH[name] ?? 'missing'} is not ${value}`);
}
const APPROVED_DARK_HIGH: Record<string, string> = {
  foreground: '#ffffff', primary: '#ffd7de', destructive: '#ffd9cc', success: '#d4f0de',
  warning: '#fbebc0', info: '#d6e6f5', border: '#ffffff',
};
for (const [name, value] of Object.entries(APPROVED_DARK_HIGH)) {
  if (DARK_HIGH[name] !== value) problems.push(`dark high-contrast --${name}: ${DARK_HIGH[name] ?? 'missing'} is not ${value}`);
}

const TOKEN_BLOCK_RE = /(?::root,\s*\.light\s*\{|^\.dark\s*\{|^\.high-contrast\s*\{|^\.dark\.high-contrast\s*\{)[^}]*\}/gm;
const stripped = css.replace(TOKEN_BLOCK_RE, '').replace(/\/\*[\s\S]*?\*\//g, '');

if (/oklch\(/i.test(css)) problems.push('globals.css: oklch colour left in the stylesheet');

for (const match of stripped.matchAll(/#[0-9a-f]{3,8}\b/gi)) {
  problems.push(`globals.css: untokenized colour literal ${match[0]}`);
}

/** Tiny rule scanner so each declaration knows its selector. */
interface RuleBlock {
  readonly selectors: string;
  readonly body: string;
  readonly line: number;
}

function scanRules(source: string): RuleBlock[] {
  const out: RuleBlock[] = [];
  const stack: string[] = [];
  const starts: number[] = [];
  let bufferStart = 0;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '{') {
      stack.push(source.slice(bufferStart, i).trim());
      starts.push(bufferStart);
      bufferStart = i + 1;
    } else if (ch === '}') {
      const selector = stack.pop() ?? '';
      const start = starts.pop() ?? 0;
      if (selector !== '' && !selector.startsWith('@')) {
        out.push({ selectors: selector, body: source.slice(bufferStart, i), line: source.slice(0, start).split('\n').length });
      }
      bufferStart = i + 1;
    }
  }
  return out;
}

const GAP_PX = new Set([0, 4, 8, 12, 16, 24, 32, 48, 64]);
const GAP_REM = new Set([0, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4]);
const TYPE_REM = new Set([0.8, 1, 1.25, 1.5625, 2.44375]);
const TYPE_PX = new Set([12.8, 16, 20, 25, 39.1]);

function spacingTokens(value: string): string[] {
  return value.replace(/\([^)]*\)/g, '').split(/\s+/).filter((token) => token !== '');
}

for (const rule of scanRules(stripped)) {
  for (const declaration of rule.body.split(';')) {
    const colon = declaration.indexOf(':');
    if (colon < 0) continue;
    const prop = declaration.slice(0, colon).trim();
    const value = declaration.slice(colon + 1).trim();
    if (value === '') continue;
    if (/^border-radius$/.test(prop) || /^border-(top|bottom)-(left|right)-radius$/.test(prop)) {
      const allowedCircle = /(dot|circle|ring)/.test(rule.selectors) && /^(999|9999)px$/.test(value);
      if (value !== 'var(--radius)' && value !== '0' && value !== '0px' && !allowedCircle) {
        problems.push(`globals.css:${rule.line}: raw border-radius "${value}" in ${rule.selectors}`);
      }
      continue;
    }
    if (/^(padding|padding-[a-z]+|margin|margin-[a-z]+|gap|row-gap|column-gap)$/.test(prop)) {
      if (/var\(--space|var\(--radius|em\b|%|clamp\(|calc\(|auto|inherit/.test(value)) continue;
      for (const token of spacingTokens(value)) {
        if (token === '0' || GAP_PX.has(Number(token.replace(/px$/, ''))) && /px$/.test(token)) continue;
        const rem = /^([0-9.]+)rem$/.exec(token);
        if (rem !== null && GAP_REM.has(Number(rem[1]))) continue;
        problems.push(`globals.css:${rule.line}: off-ladder ${prop} value "${token}" in ${rule.selectors}`);
      }
      continue;
    }
    if (prop === 'font-size') {
      if (rule.selectors.includes('text-size-') && /^(14|16|18)px$/.test(value)) continue;
      if (/var\(|em\b|inherit/.test(value) && !/rem\b|px\b/.test(value.replace(/clamp\([^)]*\)/, ''))) continue;
      if (/clamp\(/.test(value)) {
        const afterClamp = value.slice(value.indexOf('clamp(') + 6);
        const minimum = /^([0-9.]+)rem/.exec(afterClamp);
        if (minimum !== null && Number(minimum[1]) < 0.8) {
          problems.push(`globals.css:${rule.line}: font-size below the 12.8px floor (${minimum[1]}rem) in ${rule.selectors}`);
        }
        continue;
      }
      const rem = /^([0-9.]+)rem$/.exec(value);
      if (rem !== null && TYPE_REM.has(Number(rem[1]))) continue;
      const px = /^([0-9.]+)px$/.exec(value);
      if (px !== null && TYPE_PX.has(Number(px[1]))) continue;
      problems.push(`globals.css:${rule.line}: off-ladder font-size "${value}" in ${rule.selectors}`);
    }
  }
}

const BANNED_VALUES = ['0.55rem', '0.65rem', '0.7rem', '0.78rem', '0.625rem', '184px', '10px', '0.26s', '160ms', '900ms'];
for (const value of BANNED_VALUES) {
  if (css.includes(value)) problems.push(`globals.css: banned off-ladder value ${value}`);
}

const DURATION_ALLOWED = new Set(['240', '1.6', '1', '0.62', '1.2', '0.01']);
for (const match of stripped.matchAll(/(?:animation-duration|animation|transition-duration):\s*([^;]+);/g)) {
  for (const [, number, unit] of match[1].matchAll(/([0-9]*\.?[0-9]+)(ms|s)\b/g)) {
    if (unit === 'ms' && (number === '240' || number === '0.01')) continue;
    if (unit === 's' && DURATION_ALLOWED.has(number)) continue;
    problems.push(`globals.css: motion duration ${number}${unit} outside row 43 (${match[0].trim().slice(0, 80)})`);
  }
}

function files(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) files(full, out);
    else if (/\.(tsx?)$/.test(entry)) out.push(full);
  }
  return out;
}

const PALETTE = '(white|black|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)';
const PALETTE_CLASS = new RegExp(
  `(?:^|[\\s"'\`{])(?:hover:|focus:|focus-visible:|active:|disabled:|group-hover:|data-\\[[^\\]]+\\]:)?(?:bg|text|border|ring|from|via|to|fill|stroke|shadow|decoration|outline|divide|accent|caret)-${PALETTE}(?:-[0-9]+)?(?:\\/[0-9]+)?\\b`,
  'g',
);
const RETIRED_UTILITY = /\b(?:animate-pulse|animate-bounce|animate-in|duration-300|duration-500|duration-1000)\b/;
const OFF_LADDER_TEXT = /\btext-(?:3xl|4xl|5xl|6xl|7xl|8xl|9xl)\b|\btext-\[[0-9.]+(?:px|rem)\]/;

for (const file of files(SRC)) {
  const source = readFileSync(file, 'utf8');
  const rel = relative(ROOT, file);
  if (!rel.endsWith('manifest.ts')) {
    for (const match of source.matchAll(/#[0-9a-f]{3,8}\b/gi)) {
      if (match[0].includes('#185')) continue;
      problems.push(`${rel}: untokenized colour literal ${match[0]}`);
    }
    if (/oklch\(/i.test(source)) problems.push(`${rel}: oklch colour in source`);
  }
  for (const match of source.matchAll(PALETTE_CLASS)) {
    problems.push(`${rel}: Tailwind palette utility "${match[0].trim()}"`);
  }
  if (RETIRED_UTILITY.test(source)) problems.push(`${rel}: retired motion utility ${RETIRED_UTILITY.exec(source)?.[0]}`);
  if (OFF_LADDER_TEXT.test(source)) problems.push(`${rel}: off-ladder text utility ${OFF_LADDER_TEXT.exec(source)?.[0]}`);
  for (const value of BANNED_VALUES) {
    if (value === '10px' || value === '0.26s' || value === '160ms' || value === '900ms' || value === '184px') {
      if (source.includes(value)) problems.push(`${rel}: banned off-ladder value ${value}`);
    }
  }
}

if (problems.length > 0) {
  for (const problem of problems) console.log(`FAIL ${problem}`);
  console.log(`\n${problems.length} token defect(s)`);
  process.exit(1);
}
console.log('PASS design tokens: palette, radii, spacing, type and motion match DESIGN.md');
console.log(`tokens checked: light ${Object.keys(LIGHT).length}, dark ${Object.keys(DARK).length}, high contrast ${Object.keys(HIGH).length}/${Object.keys(DARK_HIGH).length}`);
