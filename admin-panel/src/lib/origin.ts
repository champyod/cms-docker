import type { NextRequest } from 'next/server';

/** The host the browser addressed, preferring the one the front proxy recorded. */
export function requestHost(request: NextRequest): string {
  const forwarded = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  return (forwarded || request.headers.get('host') || new URL(request.url).host).toLowerCase();
}

// Why both signals: a page cannot forge Origin, and Sec-Fetch-Site is written by the browser itself,
// so a request that satisfies neither has not shown it came from this panel's own page.
export function isSameOriginPost(request: NextRequest): boolean {
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite !== null && fetchSite !== 'same-origin') return false;
  const origin = request.headers.get('origin');
  if (origin === null) return false;
  try {
    return new URL(origin).host.toLowerCase() === requestHost(request);
  } catch {
    return false;
  }
}
