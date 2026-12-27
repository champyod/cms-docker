/**
 * A route the reader is authenticated for but may not read (DESIGN.md row 23d-where).
 *
 * The digest survives the server-to-client error boundary, so the boundary can tell a denial from
 * a crash without exposing the permission key.
 */
export const ROUTE_DENIED_DIGEST = 'ROUTE_DENIED';

export class RouteDeniedError extends Error {
  readonly digest = ROUTE_DENIED_DIGEST;

  constructor() {
    super('Route denied');
    this.name = 'RouteDeniedError';
  }
}

export function isRouteDenied(error: unknown): boolean {
  if (error instanceof RouteDeniedError) return true;
  return typeof error === 'object' && error !== null && 'digest' in error && error.digest === ROUTE_DENIED_DIGEST;
}
