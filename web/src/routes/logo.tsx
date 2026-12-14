import { useEffect, useState } from 'react';
import { fetchLogoStatus, removeLogo, type LogoStatus } from '../api/logo';

export function LogoPage() {
  const [status, setStatus] = useState<LogoStatus | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchLogoStatus(controller.signal)
      .then(setStatus)
      .catch((reason: Error) => {
        if (reason.name !== 'AbortError') setError(reason.message);
      });
    return () => controller.abort();
  }, []);

  function remove() {
    const controller = new AbortController();
    setError(null);
    removeLogo(controller.signal)
      .then(() => {
        setStatus({ kind: 'none' });
        setNotice('Logo removed');
      })
      .catch((reason: Error) => {
        if (reason.name !== 'AbortError') setError(reason.message);
      });
  }

  return (
    <section>
      <h1>Ranking logo</h1>
      {error !== null && <p role="alert">Request failed: {error}</p>}
      {status === null && error === null && <p>Loading…</p>}
      {status?.kind === 'none' && <p>No logo — the stock image is shown</p>}
      {status?.kind === 'image' && (
        <img data-role="logo" src="/api/ranking/logo" alt="Ranking logo" />
      )}
      {notice !== null && <p data-notice="removed">{notice}</p>}
      <button type="button" data-action="remove" onClick={remove}>
        Remove logo
      </button>
    </section>
  );
}
