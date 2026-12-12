import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { withBasePath } from "@/lib/base-path";
import { DEFAULT_LOCALE, SUPPORTED_LOCALES } from "@/lib/locales";
import { REQUEST_PATH_HEADER } from "@/lib/request-path";
import { slideSessionCookie } from "@/lib/auth";
import { isSameOriginPost } from "@/lib/origin";
import { readSessionClaims, SESSION_COOKIE_NAME } from "@/lib/session-token";

const BYPASSED_PATH_FRAGMENTS = ["_next", "api", "static", "."];

/** Next's own header on a server-action POST; present means the request runs an action, not a page. */
const ACTION_HEADER = "next-action";

/** The refusal an anonymous action gets: the API's body, because the caller is a fetch, not a page. */
const ANONYMOUS_ACTION_BODY = { success: false, error: "Unauthorized" } as const;

/** The refusal an action gets when it did not come from this panel's own pages. */
const FOREIGN_ACTION_BODY = { success: false, error: "Forbidden" } as const;

/** The build output Next serves from disk; it answers an unsupported method with a 500. */
const ASSET_PREFIX = "/_next/static";

const READ_METHODS: readonly string[] = ["GET", "HEAD"];

const ASSET_ALLOW = READ_METHODS.join(", ");

const IMAGE_OPTIMIZER_PATH = "/_next/image";

// Why: these routes own the session cookie themselves, so sliding here would race their
// own Set-Cookie and could hand a disabled admin a fresh token on the signout response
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
 * Whether this request executes a server action.
 *
 * WHY the check lives before the render: an action runs ahead of any page, so the layout's redirect
 * cannot stand in for a gate — an anonymous invocation reached the action decoder and answered 500
 * with a digest (F-105). The login action itself must stay reachable without a session, which is why
 * the auth paths are exempt below.
 */
function isServerAction(request: NextRequest): boolean {
  return request.method === "POST" && request.headers.get(ACTION_HEADER) !== null;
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

/**
 * Continue with the request's own path stamped on it.
 *
 * WHY every path is stamped, /api included: a server action and a route handler are handed no URL,
 * and the actorless surface has to tell an /api call (answer 401) from a page or an action (send to
 * the login). This is the last place that knows the path, and the value it writes wins over one the
 * caller sent.
 */
function forward(request: NextRequest): NextResponse {
  const headers = new Headers(request.headers);
  headers.set(REQUEST_PATH_HEADER, request.nextUrl.pathname);
  return NextResponse.next({ request: { headers } });
}

/** The locale a path is already served under, so the gate sends a Thai user to the Thai login. */
function localeOf(pathname: string): string | undefined {
  return SUPPORTED_LOCALES.find(
    (locale) => pathname === `/${locale}` || pathname.startsWith(`/${locale}/`)
  );
}

/**
 * Whether the request carries a session the server can verify.
 *
 * WHY the gate lives here and not in the layout: Next renders the layout and the page in
 * parallel, so a layout redirect cannot stop the page's own query from running. Every table is
 * row-level secured on `cms.actor`, so that query throws (`MissingDbActorError`) instead of
 * returning nothing — which surfaces as a 500 error page where a login redirect belongs. Gating
 * before the render removes the whole class, for every route, present and future.
 */
async function hasLiveSession(request: NextRequest): Promise<boolean> {
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  return token === undefined ? false : (await readSessionClaims(token)) !== null;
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
  if (isServerAction(request) && !isSameOriginPost(request)) {
    return NextResponse.json(FOREIGN_ACTION_BODY, { status: 403 });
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

  if (
    isServerAction(request) &&
    !pathname.includes(SESSION_OWNED_PATH_FRAGMENT) &&
    !(await hasLiveSession(request))
  ) {
    return NextResponse.json(ANONYMOUS_ACTION_BODY, { status: 401 });
  }

  const localeRedirect = resolveLocaleRedirect(request);
  if (localeRedirect) {
    return localeRedirect;
  }

  // Order matters: the locale is resolved first, the gate second, so a bare path still lands on its
  // localised URL and the gate only ever judges a path that already names its locale.
  const locale = localeOf(pathname);
  if (locale !== undefined && !pathname.includes(SESSION_OWNED_PATH_FRAGMENT)) {
    if (!(await hasLiveSession(request))) {
      return NextResponse.redirect(new URL(withBasePath(`/${locale}/auth/login`), request.url));
    }
  }

  const response = forward(request);
  if (!pathname.includes(SESSION_OWNED_PATH_FRAGMENT)) {
    await slideSessionCookie(request, response);
  }
  return response;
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
