import { useEffect, useState } from 'react';
import { useParams } from '@tanstack/react-router';
import { fetchManagers } from '../api/lists';
import type { ManagerRow } from '../types';

export function ManagersPage() {
  const { id } = useParams({ strict: false }) as { id?: string };
  const datasetId = id ?? '';
  const [managers, setManagers] = useState<readonly ManagerRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchManagers(datasetId, controller.signal)
      .then((page) => setManagers(page.data))
      .catch((reason: Error) => {
        if (reason.name !== 'AbortError') setError(reason.message);
      });
    return () => controller.abort();
  }, [datasetId]);

  return (
    <section>
      <h1>Dataset {datasetId} managers</h1>
      {error !== null && <p role="alert">Request failed: {error}</p>}
      {managers === null && error === null && <p>Loading…</p>}
      {managers !== null && managers.length === 0 && <p>No managers attached</p>}
      {managers !== null && managers.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>File</th>
              <th>Digest</th>
            </tr>
          </thead>
          <tbody>
            {managers.map((manager) => (
              <tr key={manager.id}>
                <td>{manager.filename}</td>
                <td>{manager.digest}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
