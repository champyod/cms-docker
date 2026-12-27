import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  NO_FLASH_DISPLAY_SCRIPT,
  TEXT_SIZE_COOKIE_NAME,
} from '@/lib/display-density';

/**
 * Display preferences span three files that cannot see each other: a hook that writes a cookie, a
 * pre-paint script that turns that cookie into classes on <html>, and stylesheet rules keyed on
 * those class names. Nothing type-checks across that boundary, so a rename in any one of them turns
 * the setting into a control that saves a preference and changes nothing.
 */

const PANEL_ROOT = path.resolve(__dirname, '..');
const CSS = fs.readFileSync(path.join(PANEL_ROOT, 'src/app/globals.css'), 'utf8');

describe('display preferences reach the stylesheet', () => {
  it('names the classes the stylesheet keys on', () => {
    expect(NO_FLASH_DISPLAY_SCRIPT).toContain("'text-size-'");
    for (const size of ["'small'", "'medium'", "'large'"]) {
      expect(NO_FLASH_DISPLAY_SCRIPT, `${size} is not an allowed text size`).toContain(size);
    }
  });

  it('reads the cookie the hook writes', () => {
    expect(NO_FLASH_DISPLAY_SCRIPT).toContain(TEXT_SIZE_COOKIE_NAME);
  });

  it('has a rule for every text size the script applies', () => {
    for (const size of ['small', 'medium', 'large']) {
      expect(CSS, `no rule for text-size-${size}`).toMatch(
        new RegExp(`\\.text-size-${size}\\s*\\{`),
      );
    }
  });

  it('carries no compact density preference (rows 7 and 23f)', () => {
    expect(NO_FLASH_DISPLAY_SCRIPT).not.toContain('density');
    expect(CSS).not.toContain('density-compact');
  });
});
