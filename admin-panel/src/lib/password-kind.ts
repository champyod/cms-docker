export type PasswordKind = 'bcrypt' | 'plaintext';

export const DEFAULT_PASSWORD_KIND: PasswordKind = 'bcrypt';

export function isPasswordKind(value: unknown): value is PasswordKind {
  return value === 'bcrypt' || value === 'plaintext';
}
