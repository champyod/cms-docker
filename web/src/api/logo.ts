import { ApiFailure } from './users';

export type LogoStatus = { readonly kind: 'none' } | { readonly kind: 'image' };

function isNoLogo(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const answer = value as { success?: unknown; exists?: unknown };
  return answer.success === true && answer.exists === false;
}

/** The route answers the image itself when one is set, and a JSON "no logo" otherwise. */
export async function fetchLogoStatus(signal: AbortSignal): Promise<LogoStatus> {
  const response = await fetch('/api/ranking/logo', { headers: { accept: '*/*' }, signal });
  const type = response.headers.get('content-type') ?? '';
  if (!response.ok) throw new ApiFailure(response.status, `HTTP ${response.status}`);
  if (type.startsWith('image/')) return { kind: 'image' };
  const body: unknown = await response.json().catch(() => null);
  if (!isNoLogo(body)) throw new ApiFailure(response.status, `HTTP ${response.status}`);
  return { kind: 'none' };
}

/** Removing puts the stock image back; the answer says so rather than returning the new logo. */
export async function removeLogo(signal: AbortSignal): Promise<void> {
  const response = await fetch('/api/ranking/logo', { method: 'DELETE', signal });
  const body: unknown = await response.json().catch(() => null);
  const reverted = typeof body === 'object' && body !== null && (body as { reverted?: unknown }).reverted === true;
  if (!response.ok || !reverted) throw new ApiFailure(response.status, `HTTP ${response.status}`);
}
