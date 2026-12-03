// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guards for three fixes of 2026-12-03 that have no test of their shape.
 *
 * WHY these sit beside the pairing tests: each fix corrected something a gate could not see, and a comment alone
 * does not stop the shape from coming back. Each assertion names the defect it refuses.
 */
const ROOT = resolve(process.cwd());
const read = (path: string): string => readFileSync(resolve(ROOT, path), 'utf8');

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/.tsx?$/.test(entry)) out.push(full);
  }
  return out;
}

describe('the fixes that a gate cannot see', () => {
  it('the selection bar can grow when a phone wraps it, so it cannot paint over the rows', () => {
    const bar = read('src/components/core/BulkActionBar.tsx');
    // A fixed 44px box with wrapping content spilled its second line over the table (seen at 400px).
    expect(bar).toContain('min-h-11');
    expect(bar).toMatch(/flex-wrap/);
  });

  it('the shared field surface carries the decided disabled state and the invalid border', () => {
    const styles = read('src/components/core/fieldStyles.tsx');
    expect(styles).toContain('disabled:opacity-45');
    expect(styles).toContain('aria-invalid:border-destructive');
    // The duplicate copy inside FormField is what let a rule reach inputs and miss textareas.
    const formField = read('src/components/core/FormField.tsx');
    expect(formField).toContain('const FIELD_CLASSES = FIELD_BASE;');
  });


  it('every hand-rolled select surface carries the decided disabled state', () => {
    // The five selects that state their own shape had a disabled state that looked editable (2026-12-03).
    const sources = walk(resolve(ROOT, 'src'))
      .map((path) => ({ path, text: readFileSync(path, 'utf8') }))
      .filter(({ text }) => text.includes('h-11 w-full'));
    expect(sources.length).toBeGreaterThan(0);
    for (const { path, text } of sources) {
      expect(text, path).toContain('disabled:opacity-45');
    }
  });


  it('the adapters are reached only through core, never from a feature', () => {
    // The core boundary is what keeps a page from styling itself: only core and the adapter layer may import ui/.
    const files = walk(resolve(ROOT, 'src'));
    const offenders = files
      .filter((path) => !path.includes('/components/core/') && !path.includes('/components/ui/'))
      .filter((path) => readFileSync(path, 'utf8').includes("from '@/components/ui/"));
    expect(offenders).toHaveLength(0);
  });


  it('direct fetch from a component stays limited to the two justified callers', () => {
    // CLAUDE.md says a client call goes through apiClient. Two components call fetch directly: one downloads a zip
    // blob, which apiClient's JSON parse cannot carry, and one reads a JSON API route with its own error shape. The
    // list is pinned so a third has to be argued for rather than discovered.
    const components = walk(resolve(ROOT, 'src/components'));
    const callers = components
      .filter((path) => readFileSync(path, 'utf8').includes('fetch('))
      .map((path) => path.replace(resolve(ROOT) + '/', ''));
    expect(callers.sort()).toEqual([
      'src/components/submissions/SubmissionActionBar.tsx',
      'src/components/submissions/TestcaseDetailTable.tsx',
    ]);
  });


  it('every dialog in feature code passes a title, so it has an accessible name', () => {
    // Measured on 2026-12-03: 48 dialog uses outside core and ui, all with a title. Pinned here so a new one
    // cannot arrive nameless.
    const files = walk(resolve(ROOT, 'src/components'))
      .filter((path) => !path.includes('/components/core/') && !path.includes('/components/ui/'));
    const untitled: string[] = [];
    for (const path of files) {
      const source = readFileSync(path, 'utf8');
      for (const match of source.matchAll(/<Dialog\b/g)) {
        const tail = source.slice(match.index, match.index + 600);
        if (!/title=/.test(tail)) untitled.push(path.replace(resolve(ROOT) + '/', ''));
      }
    }
    expect(untitled).toEqual([]);
  });


  it('every icon-only button carries a name', () => {
    // Measured on 2026-12-03: 36 icon-only Button uses, all with aria-label or tooltip. An icon-only control with
    // neither is unnameable to a screen reader, which is the one thing the tooltip decision cannot fix afterwards.
    const files = walk(resolve(ROOT, 'src'));
    const nameless: string[] = [];
    for (const path of files) {
      const source = readFileSync(path, 'utf8');
      for (const match of source.matchAll(/<Button\b/g)) {
        const window = source.slice(match.index, match.index + 400);
        if (!/iconOnly/.test(window)) continue;
        if (!/aria-label=|tooltip=|ariaLabel=/.test(window)) nameless.push(path.replace(resolve(ROOT) + '/', ''));
      }
    }
    expect(nameless).toEqual([]);
  });

  it('the selection checkbox has one definition and no hand-written copies', () => {
    // WHY widened: the first version pinned only the full literal, so 'size-4 accent-primary' written in four
    // components was invisible. The rule is the checkbox class, however much of it a caller retypes (2026-12-03).
    const sources = walk(resolve(ROOT, 'src')).map((path) => ({ path, text: readFileSync(path, 'utf8') }));
    const owners = sources.filter(({ text }) => text.includes("'size-4 accent-primary cursor-pointer'")).map(({ path }) => path);
    expect(owners).toHaveLength(1);
    expect(owners[0]).toContain('SelectionColumn');
    const copies = sources
      .filter(({ path }) => !path.includes('SelectionColumn'))
      .filter(({ text }) => text.includes('size-4 accent-primary'))
      .map(({ path }) => path.replace(resolve(ROOT) + '/', ''));
    expect(copies).toEqual([]);
  });
});
