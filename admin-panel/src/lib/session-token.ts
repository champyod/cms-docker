/*
 * The session cookie's name and path.
 *
 * The session itself is issued and verified by the backend API; the panel only clears this cookie
 * on sign-out, so the constants live on their own instead of pulling a JWT implementation into the
 * Next.js shell.
 */

// Why the name is configurable: two panels on one host — a /beta deployment beside the root one —
// share a cookie namespace, and a name only one of them writes is what keeps their sessions apart.
export const SESSION_COOKIE_NAME = process.env.SESSION_COOKIE_NAME?.trim() || 'session';

// Why: a clear must repeat the path the cookie was written with. Without it the browser scopes the
// expiring cookie to the request directory and keeps the original session alive.
export const SESSION_COOKIE_PATH = '/';
