import { ApiFailure } from './users';

export interface ContestUsernameAnswer {
  readonly success: boolean;
  readonly username: string | null;
}

function isAnswer(value: unknown): value is ContestUsernameAnswer {
  if (typeof value !== 'object' || value === null) return false;
  const answer = value as Partial<ContestUsernameAnswer>;
  return answer.success === true && (answer.username === null || typeof answer.username === 'string');
}

/** The panel asks for one contest's username for one user; the two ids are the whole query. */
export async function fetchContestUsername(
  contestId: string,
  userId: string,
  signal: AbortSignal,
): Promise<ContestUsernameAnswer> {
  const params = new URLSearchParams({ contest_id: contestId, user_id: userId });
  const response = await fetch(`/api/contest-usernames?${params.toString()}`, {
    headers: { accept: 'application/json' },
    signal,
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok || !isAnswer(body)) {
    const error =
      typeof body === 'object' && body !== null && typeof (body as { error?: unknown }).error === 'string'
        ? (body as { error: string }).error
        : `HTTP ${response.status}`;
    throw new ApiFailure(response.status, error);
  }
  return body;
}
