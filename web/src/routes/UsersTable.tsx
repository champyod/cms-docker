import type { ListSort, UserRow } from '../types';

interface Column {
  readonly key: string;
  readonly label: string;
  readonly value: (row: UserRow) => string;
}

/** Column keys are the panel's `USER_SORT_KEYS`, so the sort the server receives is the same one. */
const COLUMNS: readonly Column[] = [
  { key: 'name', label: 'Name', value: (row) => `${row.first_name} ${row.last_name}` },
  { key: 'username', label: 'Username', value: (row) => row.username },
  { key: 'email', label: 'Email', value: (row) => row.email ?? '' },
  { key: 'status', label: 'Status', value: (row) => row.status ?? '' },
  { key: 'organization', label: 'Organization', value: (row) => row.organization ?? '' },
  { key: 'country', label: 'Country', value: (row) => row.country ?? '' },
];

function ariaSortFor(key: string, sort: ListSort | null): 'ascending' | 'descending' | 'none' {
  if (sort === null || sort.key !== key) return 'none';
  return sort.direction === 'asc' ? 'ascending' : 'descending';
}

interface UsersTableProps {
  readonly rows: readonly UserRow[];
  readonly sort: ListSort | null;
  readonly onSort: (key: string) => void;
}

export function UsersTable({ rows, sort, onSort }: UsersTableProps) {
  return (
    <table className="users-table">
      <thead>
        <tr>
          {COLUMNS.map((column) => (
            <th key={column.key} aria-sort={ariaSortFor(column.key, sort)}>
              <button type="button" className="sort-button" onClick={() => onSort(column.key)}>
                {column.label}
              </button>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id}>
            {COLUMNS.map((column) => (
              <td key={column.key}>{column.value(row)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
