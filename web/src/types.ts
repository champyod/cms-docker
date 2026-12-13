export type SortDirection = 'asc' | 'desc';

export interface ListSort {
  readonly key: string;
  readonly direction: SortDirection;
}

/** The row shape `usersPageSelect` gives the panel's `/api/users` list. */
export interface UserRow {
  readonly id: number;
  readonly username: string;
  readonly first_name: string;
  readonly last_name: string;
  readonly email: string | null;
  readonly timezone: string | null;
  readonly preferred_languages: readonly string[] | null;
  readonly status: string | null;
  readonly organization: string | null;
  readonly country: string | null;
}

/** The body `apiSuccess({users, total, totalPages, ...})` answers the list route with. */
export interface UsersPage {
  readonly success: true;
  readonly users: readonly UserRow[];
  readonly total: number;
  readonly totalPages: number;
  readonly currentPage: number;
  readonly perPage: number;
  readonly search: string;
}
