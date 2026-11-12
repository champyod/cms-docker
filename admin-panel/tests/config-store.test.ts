import { readFileSync } from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// WHY the mocks: these assert what a read costs and what a write files, not that Postgres stores a
// string, so the table is observed rather than exercised. The cache is the real one.
const mocks = vi.hoisted(() => ({
  findEntry: vi.fn(),
  findSection: vi.fn(),
  updateEntry: vi.fn(),
  recordAudit: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    config_entries: {
      findUnique: mocks.findEntry,
      findMany: mocks.findSection,
      update: mocks.updateEntry,
    },
  },
}));
vi.mock('@/lib/audit', () => ({ recordAudit: mocks.recordAudit }));

import {
  CONFIG_TTL_MS,
  assertConfigValue,
  ConfigValueError,
  invalidateConfigCache,
  isSecretKey,
  maskConfigValue,
  readConfigEntry,
  readConfigSection,
  readConfigValue,
  specDefault,
  swapEffect,
} from '@/lib/config-store';
import { setConfigValue } from '@/lib/panel-actions/config-entries';

function row(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    section: 'admin',
    key: 'ADMIN_PORT_EXTERNAL',
    value: '8889',
    valueType: 'port',
    swapClass: 'recreate',
    revision: 1,
    ...overrides,
  };
}

beforeEach(() => {
  mocks.findEntry.mockReset();
  mocks.findSection.mockReset();
  mocks.updateEntry.mockReset();
  mocks.recordAudit.mockReset();
  invalidateConfigCache();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-12T12:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('the reader cache', () => {
  it('answers a repeat read from memory inside the TTL', async () => {
    mocks.findEntry.mockResolvedValue(row());
    await readConfigEntry('admin', 'ADMIN_PORT_EXTERNAL');
    vi.setSystemTime(Date.now() + CONFIG_TTL_MS - 1);
    await readConfigEntry('admin', 'ADMIN_PORT_EXTERNAL');
    expect(mocks.findEntry).toHaveBeenCalledTimes(1);
  });

  it('queries the table again once the TTL has passed', async () => {
    mocks.findEntry.mockResolvedValue(row());
    await readConfigEntry('admin', 'ADMIN_PORT_EXTERNAL');
    vi.setSystemTime(Date.now() + CONFIG_TTL_MS + 1);
    mocks.findEntry.mockResolvedValue(row({ value: '9999', revision: 2 }));
    const entry = await readConfigEntry('admin', 'ADMIN_PORT_EXTERNAL');
    expect(mocks.findEntry).toHaveBeenCalledTimes(2);
    expect(entry?.value).toBe('9999');
  });

  it('drops the cached row for a section when asked', async () => {
    mocks.findEntry.mockResolvedValue(row());
    await readConfigEntry('admin', 'ADMIN_PORT_EXTERNAL');
    invalidateConfigCache('admin');
    await readConfigEntry('admin', 'ADMIN_PORT_EXTERNAL');
    expect(mocks.findEntry).toHaveBeenCalledTimes(2);
  });

  it('answers null for a key with no row', async () => {
    mocks.findEntry.mockResolvedValue(null);
    expect(await readConfigEntry('admin', 'NOT_DECLARED')).toBeNull();
  });
});

describe('section reads', () => {
  it('masks a credential by default and yields it only when asked', async () => {
    mocks.findSection.mockResolvedValue([
      row({ key: 'ADMIN_PORT_EXTERNAL', value: '8889', valueType: 'port' }),
      row({ key: 'CAPTCHA_SECRET_KEY', value: 'abc123', valueType: 'str' }),
    ]);
    const masked = await readConfigSection('admin');
    expect(masked.get('ADMIN_PORT_EXTERNAL')).toBe('8889');
    expect(masked.get('CAPTCHA_SECRET_KEY')).toBe('<hidden>');

    invalidateConfigCache();
    const full = await readConfigSection('admin', { includeSecrets: true });
    expect(full.get('CAPTCHA_SECRET_KEY')).toBe('abc123');
  });
});

describe('masking', () => {
  it('treats a key as secret from its name alone', () => {
    expect(isSecretKey('POSTGRES_PASSWORD')).toBe(true);
    expect(isSecretKey('RPC_SECRET')).toBe(true);
    expect(isSecretKey('SECURITY_FEED_TOKEN')).toBe(true);
    expect(isSecretKey('CMS_SECRET_KEY')).toBe(true);
    expect(isSecretKey('ADMIN_PORT_EXTERNAL')).toBe(false);
  });

  it('never shows a credential, and shows an empty one as empty', () => {
    expect(maskConfigValue('POSTGRES_PASSWORD', 'hunter2')).toBe('<hidden>');
    expect(maskConfigValue('POSTGRES_PASSWORD', '')).toBe('<empty>');
    expect(maskConfigValue('ADMIN_PORT_EXTERNAL', '8889')).toBe('8889');
  });
});

describe('type validation', () => {
  it('bounds a port to what a service can bind', () => {
    expect(() => assertConfigValue('port', '65535')).not.toThrow();
    expect(() => assertConfigValue('port', '70000')).toThrow(ConfigValueError);
    expect(() => assertConfigValue('port', '0')).toThrow(ConfigValueError);
    expect(() => assertConfigValue('port', 'eighty')).toThrow(ConfigValueError);
  });

  it('accepts only the two bool spellings the shell walk accepts', () => {
    expect(() => assertConfigValue('bool', 'true')).not.toThrow();
    expect(() => assertConfigValue('bool', 'TRUE')).toThrow(ConfigValueError);
  });

  it('holds an enum to its declared options', () => {
    expect(() => assertConfigValue('enum:0,1', '1')).not.toThrow();
    expect(() => assertConfigValue('enum:0,1', '2')).toThrow(ConfigValueError);
  });

  it('allows an empty url but not a non-http one', () => {
    expect(() => assertConfigValue('url', '')).not.toThrow();
    expect(() => assertConfigValue('url', 'https://example.test')).not.toThrow();
    expect(() => assertConfigValue('url', 'ftp://example.test')).toThrow(ConfigValueError);
  });

  it('accepts any string for str', () => {
    expect(() => assertConfigValue('str', 'anything at all')).not.toThrow();
  });

  it('refuses a declared type it has no validator for', () => {
    expect(() => assertConfigValue('duration', '5m')).toThrow(/no validator for declared type/);
  });

  it('knows every type the spec actually declares', () => {
    // WHY read the spec here: the vocabulary lives in two languages (bash for the seed, TypeScript
    // for the panel), so this is the test that a type added to the file is not validated by one side
    // and waved through by the other. The path is relative to the panel package, the cwd the suite
    // runs in.
    const spec = readFileSync(path.join('..', 'config', 'config-spec.tsv'), 'utf-8');
    const kinds = new Set(
      spec
        .split('\n')
        .filter((line) => !line.startsWith('#') && !line.startsWith('decision'))
        .map((line) => line.split('\t'))
        .filter((cols) => cols.length === 12)
        .map((cols) => cols[4].split(':')[0]),
    );
    const sample: Record<string, string> = { str: 'x', secret: 'x', port: '80', num: '1', bool: 'true', url: '', enum: '0' };
    for (const kind of kinds) {
      // A declared type with no sample here is the failure: the set is closed on purpose.
      expect(sample[kind], `no sample for declared type ${kind}`).toBeDefined();
      expect(() => assertConfigValue(kind === 'enum' ? 'enum:0,1' : kind, sample[kind] ?? '')).not.toThrow();
    }
  });
});

describe('spec defaults', () => {
  it('answers the declared default for a literal key', () => {
    expect(specDefault('admin', 'ADMIN_PORT_EXTERNAL')).toBe('8889');
  });

  it('answers null for a key whose value is generated, so no blank credential is invented', () => {
    expect(specDefault('db_default', 'POSTGRES_PASSWORD')).toBeNull();
  });

  it('answers null for a key the spec does not declare', () => {
    expect(specDefault('admin', 'NOT_DECLARED')).toBeNull();
  });

  it('is what readConfigValue falls back to when the row is absent', async () => {
    mocks.findEntry.mockResolvedValue(null);
    expect(await readConfigValue('admin', 'ADMIN_PORT_EXTERNAL')).toBe('8889');
  });
});

describe('swap effects', () => {
  it('reports a hot change as live with no command', () => {
    expect(swapEffect('hot')).toEqual({ effect: 'live', command: null });
  });

  it('reports a rendered change as needing a config sync', () => {
    expect(swapEffect('render')).toEqual({ effect: 'needs-deploy', command: './cms config sync' });
  });

  it('reports a recreated change as needing a deploy', () => {
    expect(swapEffect('recreate')).toEqual({
      effect: 'needs-deploy',
      command: './cms config sync && ./cms deploy all',
    });
  });
});

describe('the writer', () => {
  it('refuses a key the spec does not declare', async () => {
    mocks.findEntry.mockResolvedValue(null);
    await expect(
      setConfigValue({ section: 'admin', key: 'NOT_DECLARED', value: '1', actorId: 7 }),
    ).rejects.toThrow(/not declared in the configuration spec/);
    expect(mocks.updateEntry).not.toHaveBeenCalled();
  });

  it('refuses a value that fails the declared type, before any write', async () => {
    mocks.findEntry.mockResolvedValue(row());
    await expect(
      setConfigValue({ section: 'admin', key: 'ADMIN_PORT_EXTERNAL', value: '70000', actorId: 7 }),
    ).rejects.toThrow(ConfigValueError);
    expect(mocks.updateEntry).not.toHaveBeenCalled();
    expect(mocks.recordAudit).not.toHaveBeenCalled();
  });

  it('writes the new value with a bumped revision and files the actor', async () => {
    mocks.findEntry.mockResolvedValue(row());
    mocks.updateEntry.mockResolvedValue(row({ value: '8890', revision: 2 }));
    const result = await setConfigValue({
      section: 'admin',
      key: 'ADMIN_PORT_EXTERNAL',
      value: '8890',
      actorId: 7,
      reason: 'move the panel',
    });
    expect(mocks.updateEntry).toHaveBeenCalledWith({
      where: { section_key: { section: 'admin', key: 'ADMIN_PORT_EXTERNAL' } },
      data: { value: '8890', updatedBy: 'admin:7', revision: { increment: 1 } },
    });
    expect(result.changed).toBe(true);
    expect(result.effect.effect).toBe('needs-deploy');
    expect(mocks.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({ verb: 'config:set', actorId: 7, reason: 'move the panel' }),
    );
  });

  it('files a script-side write under the system identity', async () => {
    mocks.findEntry.mockResolvedValue(row());
    mocks.updateEntry.mockResolvedValue(row({ value: '8890', revision: 2 }));
    await setConfigValue({ section: 'admin', key: 'ADMIN_PORT_EXTERNAL', value: '8890', actorId: null });
    expect(mocks.updateEntry).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ updatedBy: 'system:cli' }) }),
    );
  });

  it('does not write or audit a re-save of the same value', async () => {
    mocks.findEntry.mockResolvedValue(row());
    const result = await setConfigValue({
      section: 'admin',
      key: 'ADMIN_PORT_EXTERNAL',
      value: '8889',
      actorId: 7,
    });
    expect(result.changed).toBe(false);
    expect(mocks.updateEntry).not.toHaveBeenCalled();
    expect(mocks.recordAudit).not.toHaveBeenCalled();
  });

  it('keeps a credential out of the audit row and out of the cache it drops', async () => {
    mocks.findEntry.mockResolvedValue(row({ key: 'CAPTCHA_SECRET_KEY', valueType: 'str', value: 'old' }));
    mocks.updateEntry.mockResolvedValue(row({ key: 'CAPTCHA_SECRET_KEY', valueType: 'str', value: 'new' }));
    await setConfigValue({ section: 'admin', key: 'CAPTCHA_SECRET_KEY', value: 'new', actorId: 7 });
    expect(mocks.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        beforeValues: { value: '<hidden>' },
        afterValues: { value: '<hidden>' },
      }),
    );
  });
});
