import bcrypt from 'bcryptjs';

/**
 * Storage mode for credential columns.
 * - `bcrypt`    → `bcrypt:<hash>` (production standard, not revealable)
 * - `plaintext` → `plaintext:<raw>` (revealable in edit forms)
 */
export type PasswordKind = 'bcrypt' | 'plaintext';

/** Default storage mode when a caller omits or sends an invalid `passwordKind`. */
export const DEFAULT_PASSWORD_KIND: PasswordKind = 'bcrypt';

const BCRYPT_PREFIX = 'bcrypt:';
const PLAINTEXT_PREFIX = 'plaintext:';

// Same difficulty as `cmscommon.crypto.BCRYPT_ROUNDS`: one credential store, one work factor.
const BCRYPT_SALT_ROUNDS = 12;

/** A bcrypt hash as bcrypt itself writes it, so a stored hash is never re-hashed as a password. */
const BCRYPT_HASH = /^\$2[abxy]\$\d{2}\$[./A-Za-z0-9]{53}$/;

/** Raised instead of storing a value that is already a credential, which would make it the password. */
export class AdminCredentialFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AdminCredentialFormatError';
  }
}

/** Admin credentials are bcrypt-only; participant credentials keep the explicit storage-kind contract. */
export async function formatBcryptPassword(raw: string): Promise<string> {
  const salt = await bcrypt.genSalt(BCRYPT_SALT_ROUNDS);
  const hash = await bcrypt.hash(raw, salt);
  return `${BCRYPT_PREFIX}${hash}`;
}

/**
 * The one way an admin password becomes stored credential material: bcrypt, and no storage mode to
 * choose. A value that already carries a storage prefix or is a bare hash is refused rather than
 * hashed — storing it would replace the password with the stored form of another one.
 */
export async function formatAdminCredential(raw: string): Promise<string> {
  if (raw.startsWith(BCRYPT_PREFIX) || raw.startsWith(PLAINTEXT_PREFIX) || BCRYPT_HASH.test(raw)) {
    throw new AdminCredentialFormatError(
      'An admin credential must be the raw password, not a stored credential form.',
    );
  }
  return formatBcryptPassword(raw);
}

/**
 * Runtime guard for untrusted `passwordKind` input (API bodies, action payloads).
 * Narrows `unknown` to `PasswordKind`; callers fall back to {@link DEFAULT_PASSWORD_KIND}.
 */
export function isPasswordKind(value: unknown): value is PasswordKind {
  return value === 'bcrypt' || value === 'plaintext';
}

/**
 * Formats a raw password into its prefixed storage representation.
 * - `plaintext` → `plaintext:<raw>`
 * - `bcrypt`    → `bcrypt:<hash>` via bcryptjs genSalt/hash at the shared cost
 *
 * The legacy CMS validator (`cmscommon.crypto.validate_password`) requires the
 * prefix — never persist a raw unprefixed value.
 */
export async function formatStoredPassword(kind: PasswordKind, raw: string): Promise<string> {
  if (kind === 'plaintext') {
    return `${PLAINTEXT_PREFIX}${raw}`;
  }
  return formatBcryptPassword(raw);
}

/**
 * Splits a stored credential into its kind and payload.
 * - `'plaintext:x'` → `{ kind: 'plaintext', value: 'x' }`
 * - `'bcrypt:h'`    → `{ kind: 'bcrypt', value: 'h' }` (hash without prefix)
 * - Legacy no-colon values and null/undefined/empty → `{ kind: 'plaintext', ... }`
 *   (legacy raw values were stored unprefixed; empty means "no password set")
 */
export function parseStoredPassword(stored: string | null | undefined): { kind: PasswordKind; value: string } {
  if (!stored) {
    return { kind: 'plaintext', value: '' };
  }
  if (stored.startsWith(PLAINTEXT_PREFIX)) {
    return { kind: 'plaintext', value: stored.slice(PLAINTEXT_PREFIX.length) };
  }
  if (stored.startsWith(BCRYPT_PREFIX)) {
    return { kind: 'bcrypt', value: stored.slice(BCRYPT_PREFIX.length) };
  }
  return { kind: 'plaintext', value: stored };
}
