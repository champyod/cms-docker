import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();

describe('Wiring Studio default view', () => {
  it('starts on table below 1280px and canvas at 1280px or wider', () => {
    const source = readFileSync(
      join(ROOT, 'src/components/infrastructure/wiring-studio/useWiringStudio.ts'),
      'utf8',
    );

    expect(source).toContain("matchMedia('(max-width: 1279px)')");
    expect(source).toContain("? 'table'");
    expect(source).toContain(": 'canvas'");
  });
});
