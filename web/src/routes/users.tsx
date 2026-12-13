import { useEffect, useState } from 'react';
import { fetchUsersPage } from '../api/users';
import type { ListSort, UsersPage } from '../types';
import { UsersTable } from './UsersTable';
import { describeFailure, nextSort, pageLabel } from './users-helpers';

const PER_PAGE = 20;
const SEARCH_DEBOUNCE_MS = 300;

interface UsersView {
  readonly result: UsersPage | null;
  readonly error: string | null;
  readonly loading: boolean;
  readonly page: number;
  readonly draft: string;
  readonly sort: ListSort | null;
  readonly setDraft: (value: string) => void;
  readonly setPage: (page: number) => void;
  readonly toggleSort: (key: string) => void;
}

function useUsersView(): UsersView {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [sort, setSort] = useState<ListSort | null>(null);
  const [result, setResult] = useState<UsersPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(draft.trim());
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [draft]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    fetchUsersPage({ page, perPage: PER_PAGE, search, sort }, controller.signal)
      .then((next) => {
        setResult(next);
        setError(null);
        setLoading(false);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setError(describeFailure(cause));
        setLoading(false);
      });
    return () => controller.abort();
  }, [page, search, sort]);

  return {
    result,
    error,
    loading,
    page,
    draft,
    sort,
    setDraft,
    setPage,
    toggleSort: (key: string) => {
      setSort((current) => nextSort(current, key));
      setPage(1);
    },
  };
}

export function UsersPage() {
  const view = useUsersView();
  const totalPages = view.result?.totalPages ?? 1;
  return (
    <section className="users-page">
      <header className="page-header">
        <h2>Users</h2>
        <label className="search-field">
          Search
          <input
            type="search"
            value={view.draft}
            placeholder="username, name, email"
            onChange={(event) => view.setDraft(event.target.value)}
          />
        </label>
      </header>
      {view.error !== null ? (
        <p role="alert" className="notice">
          {view.error}
        </p>
      ) : null}
      {view.loading ? <p className="muted">Loading users…</p> : null}
      {view.result !== null && !view.loading ? (
        view.result.users.length > 0 ? (
          <UsersTable rows={view.result.users} sort={view.sort} onSort={view.toggleSort} />
        ) : (
          <p className="muted">No user matches this search.</p>
        )
      ) : null}
      <footer className="pagination">
        <button type="button" onClick={() => view.setPage(Math.max(view.page - 1, 1))} disabled={view.loading || view.page <= 1}>
          Previous
        </button>
        <span className="muted">{pageLabel(view.result, view.page)}</span>
        <button type="button" onClick={() => view.setPage(Math.min(view.page + 1, totalPages))} disabled={view.loading || view.page >= totalPages}>
          Next
        </button>
      </footer>
    </section>
  );
}
