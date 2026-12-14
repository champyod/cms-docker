import { useEffect, useState } from 'react';
import { fetchGroups } from '../api/lists';
import type { ContestantGroupRow } from '../types';

const COLUMNS: readonly { label: string; value: (row: ContestantGroupRow) => string }[] = [
  { label: 'Name', value: (row) => row.name },
  { label: 'Description', value: (row) => row.description ?? '' },
  { label: 'Members', value: (row) => String(row.member_count) },
];

export function GroupsPage() {
  const [groups, setGroups] = useState<readonly ContestantGroupRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchGroups(controller.signal)
      .then((page) => setGroups(page.groups))
      .catch((reason: Error) => {
        if (reason.name !== 'AbortError') setError(reason.message);
      });
    return () => controller.abort();
  }, []);

  return (
    <section>
      <h1>Contestant groups</h1>
      {error !== null && <p role="alert">Request failed: {error}</p>}
      {groups === null && error === null && <p>Loading…</p>}
      {groups !== null && groups.length === 0 && <p>No contestant groups yet</p>}
      {groups !== null && groups.length > 0 && (
        <table>
          <thead>
            <tr>
              {COLUMNS.map((column) => (
                <th key={column.label}>{column.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map((group) => (
              <tr key={group.id}>
                {COLUMNS.map((column) => (
                  <td key={column.label}>{column.value(group)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
