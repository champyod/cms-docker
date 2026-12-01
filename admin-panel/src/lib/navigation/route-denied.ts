/**
 * The error a route throws when the reader may not open it.
 *
 * Topic 23d-where (2026-12-01, C) decided the panel reveals a denial instead of concealing it as a 404 for
 * a route that exists: the page renders its own shape under the veil with the stamp, so a reader is told
 * that the surface is withheld rather than that the panel has lost it.
 *
 * WHY this module holds only the class: the thrown value is read by a client error boundary, and the
 * authorization module beside it is server-only. Keeping the class in its own file is what lets both
 * import one definition without dragging the server into the browser bundle.
 */
export class RouteDeniedError extends Error {
  readonly status = 403;

  constructor(readonly routeId: string) {
    super('Route denied: ' + routeId);
    this.name = 'RouteDeniedError';
  }
}
