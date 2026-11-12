import { prisma } from '@/lib/prisma';
import { configSpecRow } from '@/lib/config-spec.generated';
import { PANEL_READ_TIMEOUT_MS, withTimeout } from './with-timeout';

/**
 * The runtime side of configuration: one reader over `config_entries`.
 *
 * WHY a cache at all: a configuration value is read on the path of a page render and of a service
 * tick, and the row behind it changes when an operator edits it — once a week, not once a request.
 * Querying the table per read buys no fresher an answer, so the TTL bounds staleness instead.
 *
 * WHY five seconds, the same number as the registry: src/cms/db/util.py caches the contest binding
 * for REGISTRY_CONTEST_TTL_SECONDS = 5.0, so "an edit is live within five seconds unless it needs a
 * redeploy" is one rule an operator learns once, rather than one rule per subsystem.
 *
 * WHY the cache is invalidated on write as well as expired: the TTL is what makes a *different*
 * process see the change; the panel that performed the write should not wait for its own edit.
 */

export const CONFIG_TTL_MS = 5_000;

export type ConfigSwapClass = 'hot' | 'recreate' | 'render';

export interface ConfigEntry {
  readonly section: string;
  readonly key: string;
  readonly value: string;
  readonly valueType: string;
  readonly swapClass: ConfigSwapClass;
  readonly revision: number;
}

export interface ConfigSwapEffect {
  /** `live` means the runtime reads the new value on its next cache miss, with no restart. */
  readonly effect: 'live' | 'needs-deploy';
  /** The command that makes a `needs-deploy` value take effect, or null when none is needed. */
  readonly command: string | null;
}

/** A value that cannot be accepted: a type violation, or a key the spec does not declare. */
export class ConfigValueError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigValueError';
  }
}

interface Slot {
  readonly entry: ConfigEntry;
  readonly expires: number;
}

const slots = new Map<string, Slot>();
const sectionLoaded = new Map<string, number>();

function slotKey(section: string, key: string): string {
  // NUL cannot appear in a section or key, so no pair collides with another.
  return `${section}\u0000${key}`;
}

/** Drop what this process remembers, for one entry, one section, or everything. */
export function invalidateConfigCache(section?: string, key?: string): void {
  if (section === undefined) {
    slots.clear();
    sectionLoaded.clear();
    return;
  }
  if (key === undefined) {
    for (const slotKey_ of [...slots.keys()]) {
      if (slotKey_.startsWith(`${section}\u0000`)) slots.delete(slotKey_);
    }
    sectionLoaded.delete(section);
    return;
  }
  slots.delete(slotKey(section, key));
}

/**
 * A key whose value is a credential. The name is the only signal available on a row, and the spec's
 * own generator column (`hex32`, `rand_pw`) marks the same keys, so a key is secret if its name
 * says so — the same rule the setup walk's `mask_show` applies.
 */
export function isSecretKey(key: string): boolean {
  return /(PASSWORD|SECRET|TOKEN|KEY)/.test(key);
}

/** What a caller outside the backend may see: never a credential. */
export function maskConfigValue(key: string, value: string): string {
  if (!isSecretKey(key)) return value;
  if (value === '') return '<empty>';
  return '<hidden>';
}

/**
 * Whether a value satisfies its declared spec type.
 *
 * WHY this lives beside the reader and not in the form: the wizard, the panel form and the seed all
 * have to agree about what a `port` is, and one implementation is what makes that agreement
 * structural. The bounds are the type's own meaning (a port is 1..65535), not a per-key policy.
 */
export function assertConfigValue(type: string, value: string): void {
  if (type === 'str' || type === 'secret') return;
  if (type === 'port') {
    if (!/^[0-9]+$/.test(value)) throw new ConfigValueError(`not a port: ${value}`);
    const port = Number(value);
    if (port < 1 || port > 65535) throw new ConfigValueError(`port out of range 1..65535: ${value}`);
    return;
  }
  if (type === 'num') {
    if (!/^[0-9]+$/.test(value)) throw new ConfigValueError(`not a whole number: ${value}`);
    return;
  }
  if (type === 'bool') {
    if (value !== 'true' && value !== 'false') throw new ConfigValueError(`not a bool: ${value}`);
    return;
  }
  if (type === 'url') {
    if (value !== '' && !value.startsWith('http://') && !value.startsWith('https://')) {
      throw new ConfigValueError(`not an http(s) URL: ${value}`);
    }
    return;
  }
  if (type.startsWith('enum:')) {
    const options = type.slice('enum:'.length).split(',');
    if (!options.includes(value)) {
      throw new ConfigValueError(`${value} is not one of: ${options.join(', ')}`);
    }
    return;
  }
  // WHY a refusal instead of a pass: the parity gate holds the spec's type vocabulary to
  // CONFIG_SPEC_TYPES, so a type reaching here is one this function was never taught. Accepting it
  // would make "validated" mean "validated only for the types someone remembered".
  throw new ConfigValueError(`no validator for declared type ${type}`);
}

/**
 * The default the spec declares for a key, or null when it declares none.
 *
 * WHY a generated key answers null and not an empty string: `rand_pw` and `hex32` describe a secret
 * the setup walk generates, so there is no default value to fall back on — inventing an empty one
 * would let a caller store a blank credential in place of a generated one.
 */
export function specDefault(section: string, key: string): string | null {
  const row = configSpecRow(section, key);
  if (row === undefined) return null;
  if (row.generator !== 'none') return null;
  return row.default;
}

/** What a change to a value in this class costs before the runtime acts on it. */
export function swapEffect(swapClass: ConfigSwapClass): ConfigSwapEffect {
  if (swapClass === 'hot') return { effect: 'live', command: null };
  if (swapClass === 'render') return { effect: 'needs-deploy', command: './cms config sync' };
  return { effect: 'needs-deploy', command: './cms config sync && ./cms deploy all' };
}

/** One entry, from memory inside the TTL and from the table after it. */
export async function readConfigEntry(section: string, key: string): Promise<ConfigEntry | null> {
  const cached = slots.get(slotKey(section, key));
  if (cached !== undefined && cached.expires > Date.now()) return cached.entry;

  const row = await withTimeout(
    prisma.config_entries.findUnique({ where: { section_key: { section, key } } }),
    PANEL_READ_TIMEOUT_MS,
    'The configuration read did not finish in time.',
  );
  if (row === null) {
    slots.delete(slotKey(section, key));
    return null;
  }
  const entry = toEntry(row);
  slots.set(slotKey(section, key), { entry, expires: Date.now() + CONFIG_TTL_MS });
  return entry;
}

/** The value of one key: the row when there is one, otherwise the spec's declared default. */
export async function readConfigValue(section: string, key: string): Promise<string | null> {
  const entry = await readConfigEntry(section, key);
  if (entry !== null) return entry.value;
  // WHY the spec default and not the file: config.toml is the seed, so a key with no row was never
  // seeded — the declared default is what the deployment runs. Reading the file here would make it a
  // second runtime source exactly in the case where the seed has not run yet.
  return specDefault(section, key);
}

/**
 * Every row in one section.
 *
 * WHY secrets are masked by default: a settings page renders this map, and a credential that the
 * backend never needs to display must not travel to a browser because a caller forgot to ask for a
 * narrower shape. `includeSecrets` is the explicit, named way for a backend caller to get them.
 */
export async function readConfigSection(
  section: string,
  options: { includeSecrets?: boolean } = {},
): Promise<Map<string, string>> {
  const loaded = sectionLoaded.get(section);
  if (loaded === undefined || loaded <= Date.now()) {
    const rows = await withTimeout(
      prisma.config_entries.findMany({ where: { section } }),
      PANEL_READ_TIMEOUT_MS,
      'The configuration read did not finish in time.',
    );
    const expires = Date.now() + CONFIG_TTL_MS;
    for (const row of rows) {
      slots.set(slotKey(section, row.key), { entry: toEntry(row), expires });
    }
    sectionLoaded.set(section, expires);
  }
  const out = new Map<string, string>();
  for (const slot of slots.values()) {
    if (slot.entry.section !== section) continue;
    out.set(slot.entry.key, options.includeSecrets === true ? slot.entry.value : maskConfigValue(slot.entry.key, slot.entry.value));
  }
  return out;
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
    // The CHECK constraint on the column is the authority; this narrowing only keeps the type honest.
    swapClass: row.swapClass === 'hot' || row.swapClass === 'render' ? row.swapClass : 'recreate',
    revision: row.revision,
  };
}
