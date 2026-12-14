import { ApiFailure } from './users';

export interface FieldError {
  readonly field: string;
  readonly message: string;
}

export type PatchResult =
  | { readonly kind: 'updated'; readonly message: string }
  | { readonly kind: 'invalid'; readonly message: string; readonly errors: readonly FieldError[] };

function fieldErrors(value: unknown): readonly FieldError[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (typeof entry !== 'object' || entry === null) return [];
    const { field, message } = entry as { field?: unknown; message?: unknown };
    if (typeof field !== 'string' || typeof message !== 'string') return [];
    return [{ field, message }];
  });
}

/** The panel patches only the fields it was given, so the body is the changed subset, never the whole record. */
export async function patchContest(
  contestId: string,
  patch: Readonly<Record<string, string>>,
  signal: AbortSignal,
): Promise<PatchResult> {
  const response = await fetch(`/api/contests/${contestId}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(patch),
    signal,
  });
  const body: unknown = await response.json().catch(() => null);
  if (typeof body === 'object' && body !== null) {
    const answer = body as { success?: unknown; message?: unknown; error?: unknown; errors?: unknown };
    if (answer.success === true && typeof answer.message === 'string') {
      return { kind: 'updated', message: answer.message };
    }
    if (answer.success === false) {
      return {
        kind: 'invalid',
        message: typeof answer.error === 'string' ? answer.error : `HTTP ${response.status}`,
        errors: fieldErrors(answer.errors),
      };
    }
  }
  throw new ApiFailure(response.status, `HTTP ${response.status}`);
}
