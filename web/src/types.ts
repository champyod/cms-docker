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

/** The row the panel's contestant-groups query selects: id, name, description and member count. */
export interface ContestantGroupRow {
  readonly id: number;
  readonly name: string;
  readonly description: string | null;
  readonly member_count: number;
}

/** The body `/api/contestant-groups` answers with. */
export interface ContestantGroupsPage {
  readonly success: true;
  readonly groups: readonly ContestantGroupRow[];
}

/** The row `/api/datasets/[id]/managers` selects. */
export interface ManagerRow {
  readonly id: number;
  readonly filename: string;
  readonly digest: string;
}

/** The body `/api/datasets/[id]/managers` answers with; the panel wraps a list under `data`. */
export interface ManagersPage {
  readonly success: true;
  readonly data: readonly ManagerRow[];
}
