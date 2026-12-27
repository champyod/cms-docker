import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SERVER_API_TIMEOUT_MS, serverApiUrl } from "@/lib/api/serverApiFetch";
import { withBasePath } from "@/lib/base-path";
import { DEFAULT_LOCALE, SUPPORTED_LOCALES } from "@/lib/locales";
import { REQUEST_PATH_HEADER } from "@/lib/request-path";

const BYPASSED_PATH_FRAGMENTS = ["_next", "api", "static", "."];

/** The build output Next serves from disk; it answers an unsupported method with a 500. */
const ASSET_PREFIX = "/_next/static";

const READ_METHODS: readonly string[] = ["GET", "HEAD"];

const ASSET_ALLOW = READ_METHODS.join(", ");

const IMAGE_OPTIMIZER_PATH = "/_next/image";

// Why: these routes own the session cookies themselves, so they must be reachable without a
// session and must not be redirected by the page gate.
const SESSION_OWNED_PATH_FRAGMENT = "/auth/";

// Why: `/login` is the URL a person types, and it has no route — the page lives at
// `[locale]/auth/login`. This file is what adds the locale prefix, so it is also the one
// place that can correct the target before the redirect leaves the server. Without this the
// browser is sent to `/{locale}/login`, which renders the not-found page.
const AUTH_ALIASES: Record<string, string | undefined> = {
  "/login": "/auth/login",
};

/** The path with any locale prefix removed, so aliases are written once per route and not
 * once per locale. Returns `undefined` for a path nothing aliases. */
function aliasAuthPath(pathname: string): string | undefined {
  const localePrefix = SUPPORTED_LOCALES.map((locale) => `/${locale}`).find(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
  const barePath = localePrefix ? pathname.slice(localePrefix.length) || "/" : pathname;
  const alias = AUTH_ALIASES[barePath];
  return alias === undefined ? undefined : `${localePrefix ?? ""}${alias}`;
}

function isBypassedPath(pathname: string): boolean {
  return BYPASSED_PATH_FRAGMENTS.some((fragment) => pathname.includes(fragment));
}

/** Whether the path is a build asset, which is served from disk and must answer reads only. */
function isBuildAsset(pathname: string): boolean {
  return pathname === ASSET_PREFIX || pathname.startsWith(`${ASSET_PREFIX}/`);
}

/**
 * Whether the request is Next's image optimizer.
 *
 * WHY it needs its own check: the optimizer is not a static chunk. It fetches any same-origin path
 * and answers with that path's own status (401 for /api/users, 405 for an API route without a GET,
 * 500 for a missing file), so bypassing it leaves an anonymous oracle over the API surface — and
 * `_next` sitting in the bypass list is exactly what kept it outside the gate (F-503, F-310).
 */
function isImageOptimizer(pathname: string): boolean {
  return pathname === IMAGE_OPTIMIZER_PATH || pathname.startsWith(`${IMAGE_OPTIMIZER_PATH}/`);
}

interface SessionGate {
  readonly ok: boolean;
  readonly cookie?: string;
  readonly setCookies?: readonly string[];
}

/** Continue with the request's own path stamped on it, and the refreshed cookie when there is one. */
function forward(request: NextRequest, gate?: SessionGate): NextResponse {
  const headers = new Headers(request.headers);
  headers.set(REQUEST_PATH_HEADER, request.nextUrl.pathname);
  if (gate?.cookie !== undefined) headers.set("cookie", gate.cookie);
  const response = NextResponse.next({ request: { headers } });
  for (const cookie of gate?.setCookies ?? []) response.headers.append("set-cookie", cookie);
  return response;
}

/** The locale a path is already served under, so the gate sends a Thai user to the Thai login. */
function localeOf(pathname: string): string | undefined {
  return SUPPORTED_LOCALES.find(
    (locale) => pathname === `/${locale}` || pathname.startsWith(`/${locale}/`)
  );
}

function loginRedirect(request: NextRequest, locale: string): NextResponse {
  const next = `${request.nextUrl.pathname}${request.nextUrl.search}`;
  const target = `/${locale}/auth/login?next=${encodeURIComponent(next)}`;
  return NextResponse.redirect(new URL(withBasePath(target), request.url));
}

/**
 * Whether the request carries a session the admin API accepts.
 *
 * Why the gate asks the admin API instead of reading the cookie: the rotating session cookies are
 * issued and validated by the Rust service, so the local shell has no key or table to verify them.
 */
async function hasLiveSession(request: NextRequest): Promise<boolean> {
  const cookie = request.headers.get("cookie");
  if (cookie === null || cookie.trim() === "") return false;
  const response = await fetchSession(request, cookie);
  return response !== null && response.ok;
}

function requestHeaders(request: NextRequest, cookie: string): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/json", Cookie: cookie };
  const requestId = request.headers.get("x-request-id");
  if (requestId !== null && requestId !== "") headers["X-Request-Id"] = requestId;
  return headers;
}

async function fetchSession(request: NextRequest, cookie: string): Promise<Response | null> {
  try {
    return await fetch(serverApiUrl("/api/auth/session"), {
      method: "GET",
      headers: requestHeaders(request, cookie),
      cache: "no-store",
      signal: AbortSignal.timeout(SERVER_API_TIMEOUT_MS),
    });
  } catch {
    return null;
  }
}

function setCookiesOf(headers: Headers): string[] {
  if (typeof headers.getSetCookie === "function") return headers.getSetCookie();
  const single = headers.get("set-cookie");
  return single === null ? [] : [single];
}

function mergeCookies(cookie: string, setCookies: readonly string[]): string {
  const values = new Map<string, string>();
  for (const part of cookie.split(";")) {
    const index = part.indexOf("=");
    if (index <= 0) continue;
    values.set(part.slice(0, index).trim(), part.slice(index + 1).trim());
  }
  for (const header of setCookies) {
    const pair = header.split(";")[0] ?? "";
    const index = pair.indexOf("=");
    if (index <= 0) continue;
    const name = pair.slice(0, index).trim();
    const value = pair.slice(index + 1).trim();
    if (value === "" || /;\s*max-age=0\b/i.test(header)) values.delete(name);
    else values.set(name, value);
  }
  return [...values].map(([name, value]) => `${name}=${value}`).join("; ");
}

/**
 * A live session, or one refreshed once when only the short access cookie has expired.
 *
 * Why a refresh instead of a login redirect: the browser's 5-hour refresh cookie can still be
 * valid when the 15-minute access cookie dies, and a full-page navigation never reaches the
 * client-side refresh path. The rotated Set-Cookie headers ride the response and the merged Cookie
 * header is forwarded to SSR, so the page renders with the same session the browser just renewed.
 */
async function sessionGate(request: NextRequest): Promise<SessionGate> {
  const cookie = request.headers.get("cookie");
  if (cookie === null || cookie.trim() === "") return { ok: false };
  const session = await fetchSession(request, cookie);
  if (session === null) return { ok: false };
  if (session.ok) return { ok: true };
  if (session.status !== 401) return { ok: false };
  try {
    const refreshed = await fetch(serverApiUrl("/api/auth/refresh"), {
      method: "POST",
      headers: requestHeaders(request, cookie),
      cache: "no-store",
      signal: AbortSignal.timeout(SERVER_API_TIMEOUT_MS),
    });
    if (!refreshed.ok) return { ok: false };
    const setCookies = setCookiesOf(refreshed.headers);
    return { ok: true, cookie: mergeCookies(cookie, setCookies), setCookies };
  } catch {
    return { ok: false };
  }
}

function resolveLocaleRedirect(request: NextRequest): NextResponse | undefined {
  const { pathname, search } = request.nextUrl;
  const hasLocale = SUPPORTED_LOCALES.some(
    (locale) => pathname.startsWith(`/${locale}`) || pathname === `/${locale}`
  );
  const aliasedPath = aliasAuthPath(pathname);
  const target = aliasedPath ?? pathname;
  const isAliased = target !== pathname;
  // An alias is the one case that must redirect even though the path already carries a
  // locale: `/en/login` is localised and still has no route.
  if (hasLocale && !isAliased) return undefined;
  // Why the prefix is applied here: middleware emits the Location header itself, and the
  // framework adds basePath to a redirect it renders, never to one this function returns.
  const localised = hasLocale ? target : `/${DEFAULT_LOCALE}${target === "/" ? "" : target}`;
  return NextResponse.redirect(new URL(`${withBasePath(localised)}${search}`, request.url));
}

/** The refusals decided before the locale is resolved, in the order the wire depends on. */
async function preRoutingRefusal(request: NextRequest, pathname: string): Promise<NextResponse | undefined> {
  if (isBuildAsset(pathname) && !READ_METHODS.includes(request.method)) {
    return new NextResponse(null, { status: 405, headers: { Allow: ASSET_ALLOW } });
  }
  if (isImageOptimizer(pathname) && !(await hasLiveSession(request))) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  return undefined;
}

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl;

  const refusal = await preRoutingRefusal(request, pathname);
  if (refusal) return refusal;

  if (isBypassedPath(pathname)) {
    return forward(request);
  }

  const localeRedirect = resolveLocaleRedirect(request);
  if (localeRedirect) {
    return localeRedirect;
  }

  // Order matters: the locale is resolved first, the gate second, so a bare path still lands on its
  // localised URL and the gate only ever judges a path that already names its locale.
  const locale = localeOf(pathname);
  if (locale !== undefined && !pathname.includes(SESSION_OWNED_PATH_FRAGMENT)) {
    const gate = await sessionGate(request);
    if (!gate.ok) {
      return loginRedirect(request, locale);
    }
    return forward(request, gate);
  }

  return forward(request);
}

export const config = {
  matcher: [
    "/((?!_next|favicon.ico).*)",
    // The optimizer is named on its own because the pattern above must keep static chunks out.
    "/_next/image",
    // Build output is named too: it must answer reads only, and the pattern above excludes it.
    "/_next/static",
    "/_next/static/:path*",
  ],
};
