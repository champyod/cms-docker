import { useState } from 'react';
import { fetchContestUsername } from '../api/lookup';

export function ContestUsernamesPage() {
  const [contestId, setContestId] = useState('');
  const [userId, setUserId] = useState('');
  const [answer, setAnswer] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function lookUp() {
    const controller = new AbortController();
    setError(null);
    setAnswer(null);
    fetchContestUsername(contestId, userId, controller.signal)
      .then((result) => setAnswer(result.username))
      .catch((reason: Error) => {
        if (reason.name !== 'AbortError') setError(reason.message);
      });
  }

  return (
    <section>
      <h1>Contest username</h1>
      <label>
        Contest id
        <input value={contestId} onChange={(event) => setContestId(event.target.value)} />
      </label>
      <label>
        User id
        <input value={userId} onChange={(event) => setUserId(event.target.value)} />
      </label>
      <button type="button" data-action="lookup" onClick={lookUp}>
        Look up
      </button>
      {error !== null && <p role="alert">Request failed: {error}</p>}
      {answer !== null && <p data-answer="username">Username: {answer}</p>}
      {answer === null && error === null && contestId !== '' && userId !== '' && (
        <p data-answer="none">No username for this contest and user</p>
      )}
    </section>
  );
}
