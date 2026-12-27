import { describe, expect, it } from 'vitest';

import {
  SYSTEM_LOCATION_ID,
  findDefaultLocation,
  listBackupLocations,
  resolveWriteRoot,
} from '@/lib/backup-locations';

const SYSTEM = { id: SYSTEM_LOCATION_ID, label: 'Primary volume', path: '' };

describe('the one backup location', () => {
  it('lists exactly the system location', async () => {
    expect(await listBackupLocations()).toEqual([SYSTEM]);
  });

  it('defaults to the system location', async () => {
    expect(await findDefaultLocation()).toEqual(SYSTEM);
  });
});

describe('resolveWriteRoot', () => {
  it('maps every known id to no --root flag', async () => {
    expect(await resolveWriteRoot()).toEqual({ ok: true, root: null });
    expect(await resolveWriteRoot(null)).toEqual({ ok: true, root: null });
    expect(await resolveWriteRoot(SYSTEM_LOCATION_ID)).toEqual({ ok: true, root: null });
  });

  it('fails closed on an unknown id rather than falling back', async () => {
    const resolved = await resolveWriteRoot('ghost');
    expect(resolved.ok).toBe(false);
    if (!resolved.ok) expect(resolved.error).toContain('ghost');
  });
});
