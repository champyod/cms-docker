import { recordAudit } from '@/lib/audit';
import { prisma } from '@/lib/prisma';
import {
  assertConfigValue,
  ConfigValueError,
  invalidateConfigCache,
  isSecretKey,
  maskConfigValue,
  swapEffect,
  type ConfigEntry,
  type ConfigSwapEffect,
} from '@/lib/config-store';

/**
 * The one writer for `config_entries`.
 *
 * WHY one function for both callers: the panel's settings forms and `./cms config set` have to mean
 * the same thing by the same edit, and the same fact written two ways drifts. The form adds the
 * permission check and the screen refresh; the CLI adds the `root` actor. Nothing here reads a
 * request, so a plain `bun` process runs it with no panel server up.
 *
 * WHY the row must already exist: a key is declared in config/config-spec.tsv, and the seed creates
 * its row with the type and swap class the spec states. Writing a key with no row would let the
 * panel invent a setting the spec does not describe — one that no reader knows about and no deploy
 * will honour — so an unknown key is refused with the command that seeds it.
 *
 * WHY the write reports an effect instead of promising success: a `recreate` or `render` value is
 * stored immediately and is not live until a container is recreated. Reporting that as a plain
 * success is how a panel tells an operator a change took effect when a service still runs the old
 * value; the effect and the command travel back with the result.
 */

export interface SetConfigValueInput {
  readonly section: string;
  readonly key: string;
  readonly value: string;
  /** The admin the change is filed under, or null for a script-side write under `root`. */
  readonly actorId: number | null;
  /** Why the value changed; recorded on the audit row. */
  readonly reason?: string;
}

export interface SetConfigValueResult {
  readonly entry: ConfigEntry;
  readonly previous: string | null;
  readonly changed: boolean;
  readonly effect: ConfigSwapEffect;
}

export async function setConfigValue(input: SetConfigValueInput): Promise<SetConfigValueResult> {
  const { section, key, value, actorId, reason } = input;

  const row = await prisma.config_entries.findUnique({ where: { section_key: { section, key } } });
  if (row === null) {
    throw new ConfigValueError(
      `[${section}] ${key} is not declared in the configuration spec — run './cms config sync' to seed it`,
    );
  }

  // The declaration is the authority on the type, not the caller: a form that posts a string for a
  // port must fail here even if it validates nothing itself.
  assertConfigValue(row.valueType, value);

  const effect = swapEffect(row.swapClass === 'hot' || row.swapClass === 'render' ? row.swapClass : 'recreate');
  const updatedBy = actorId === null ? 'system:cli' : `admin:${actorId}`;

  if (row.value === value) {
    // A re-save of the same value is not an event: it changes no row and files no audit row.
    return { entry: toEntry(row), previous: row.value, changed: false, effect };
  }

  const updated = await prisma.config_entries.update({
    where: { section_key: { section, key } },
    data: { value, updatedBy, revision: { increment: 1 } },
  });

  // The writer's own process must not keep serving the value it just replaced.
  invalidateConfigCache(section, key);

  await recordAudit({
    verb: 'config:set',
    entity: 'config_entry',
    entityId: `${section}.${key}`,
    // WHY masked: the audit log is read by more people than the settings page, and a credential in
    // it would outlive the rotation that changed it.
    beforeValues: isSecretKey(key) ? { value: maskConfigValue(key, row.value) } : { value: row.value },
    afterValues: isSecretKey(key) ? { value: maskConfigValue(key, value) } : { value },
    reason,
    result: 'success',
    actorId,
  });

  return { entry: toEntry(updated), previous: row.value, changed: true, effect };
}

interface ConfigRow {
  readonly section: string;
  readonly key: string;
  readonly value: string;
  readonly valueType: string;
  readonly swapClass: string;
  readonly revision: number;
}

function toEntry(row: ConfigRow): ConfigEntry {
  return {
    section: row.section,
    key: row.key,
    value: row.value,
    valueType: row.valueType,
    swapClass: row.swapClass === 'hot' || row.swapClass === 'render' ? row.swapClass : 'recreate',
    revision: row.revision,
  };
}
