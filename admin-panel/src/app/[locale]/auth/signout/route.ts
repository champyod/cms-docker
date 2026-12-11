import { NextResponse, type NextRequest } from 'next/server';
import { redirect } from 'next/navigation';
import { withBasePath } from '@/lib/base-path';
import { deleteSession } from '@/lib/auth';
import { DEFAULT_LOCALE, SUPPORTED_LOCALES, type Locale } from '@/lib/locales';
import { requestHost, isSameOriginPost } from '@/lib/origin';

const REFUSAL = 'A sign-out must be posted from this panel.';

function isLocale(value: string): value is Locale {
  return SUPPORTED_LOCALES.some((locale) => locale === value);
}

function resolveLocale(candidate: string): Locale {
  return isLocale(candidate) ? candidate : DEFAULT_LOCALE;
}

function escapeAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function confirmationPage(action: string): string {
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Sign out</title></head>
<body>
<main>
<h1>Sign out</h1>
<form method="post" action="${escapeAttribute(action)}">
<button type="submit">Sign out</button>
</form>
</main>
</body>
</html>`;
}

// Why: a GET that clears the cookie is what a cross-site link exploits (F-205), while a GET is the
// only thing a navigation can reach — so the GET answers with the button and POST does the work.
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ locale: string }> },
): Promise<NextResponse> {
  const { locale: candidate } = await params;
  const action = withBasePath(`/${resolveLocale(candidate)}/auth/signout`);

  return new NextResponse(confirmationPage(action), {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex',
    },
  });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ locale: string }> },
): Promise<NextResponse> {
  const { locale: candidate } = await params;
  const locale = resolveLocale(candidate);

  if (!isSameOriginPost(request)) {
    return new NextResponse(REFUSAL, {
      status: 403,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
    });
  }

  await deleteSession();

  // Why the prefix is explicit: a Route Handler's redirect is emitted as a bare Location
  // header, while only a redirect thrown while rendering a page gets basePath added.
  redirect(withBasePath(`/${locale}/auth/login`));
}
