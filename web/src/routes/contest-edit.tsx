import { useState } from 'react';
import { patchContest, type FieldError } from '../api/contests';

const FIELDS = [
  { key: 'name', label: 'Name' },
  { key: 'description', label: 'Description' },
] as const;

export function ContestEditPage() {
  const [contestId, setContestId] = useState('');
  const [values, setValues] = useState<Readonly<Record<string, string>>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [errors, setErrors] = useState<readonly FieldError[]>([]);
  const [error, setError] = useState<string | null>(null);

  function save() {
    const controller = new AbortController();
    setNotice(null);
    setErrors([]);
    setError(null);
    // Only the fields the operator filled in are sent: the route patches, it does not replace.
    const patch = Object.fromEntries(
      FIELDS.filter((field) => (values[field.key] ?? '') !== '').map((field) => [field.key, values[field.key]]),
    );
    patchContest(contestId, patch, controller.signal)
      .then((result) => {
        if (result.kind === 'updated') {
          setNotice(result.message);
          return;
        }
        setError(result.message);
        setErrors(result.errors);
      })
      .catch((reason: Error) => {
        if (reason.name !== 'AbortError') setError(reason.message);
      });
  }

  return (
    <section>
      <h1>Edit contest</h1>
      <label>
        Contest id
        <input value={contestId} onChange={(event) => setContestId(event.target.value)} />
      </label>
      {FIELDS.map((field) => (
        <label key={field.key}>
          {field.label}
          <input
            value={values[field.key] ?? ''}
            onChange={(event) => setValues({ ...values, [field.key]: event.target.value })}
          />
        </label>
      ))}
      <button type="button" data-action="save" onClick={save}>
        Save
      </button>
      {error !== null && <p role="alert">{error}</p>}
      {errors.map((entry) => (
        <p key={entry.field} data-error={entry.field}>
          {entry.field}: {entry.message}
        </p>
      ))}
      {notice !== null && <p data-notice="updated">{notice}</p>}
    </section>
  );
}
