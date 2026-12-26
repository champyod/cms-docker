import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(__dirname, '..', 'src/app/globals.css'), 'utf8');

describe('the Wiring Studio stylesheet layer', () => {
  it('imports the xyflow stylesheet into the components layer so panel utilities win', () => {
    expect(css).toContain('@import "@xyflow/react/dist/style.css" layer(components);');
  });

  it('keeps the xyflow import with the other stylesheet imports before the base layer', () => {
    const xyflowIndex = css.indexOf('@xyflow/react/dist/style.css');
    const tailwindIndex = css.indexOf('@import "tailwindcss";');
    const baseLayerIndex = css.indexOf('@layer base');
    expect(tailwindIndex).toBeGreaterThanOrEqual(0);
    expect(xyflowIndex).toBeGreaterThan(tailwindIndex);
    expect(xyflowIndex).toBeLessThan(baseLayerIndex);
  });
});
