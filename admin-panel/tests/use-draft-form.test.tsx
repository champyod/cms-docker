// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { useDraftForm, type DraftFormSubmitResult } from '@/lib/form/useDraftForm';
import { DRAFT_PREFIX, authCoordinator } from '@/lib/auth/authCoordinator';
import { PrincipalProvider } from '@/lib/auth/principalContext';

const schema = z.object({
  name: z.string().trim().min(1, 'Name is required'),
  seats: z
    .string()
    .refine(
      (value) => value.trim() !== '' && Number.isInteger(Number(value)) && Number(value) >= 1,
      'Seats must be a whole number of at least 1',
    )
    .transform((value) => Number(value)),
});

const DEFAULT_VALUES = { name: '', seats: '1' };

type Submit = (values: { name: string; seats: number }) => Promise<DraftFormSubmitResult> | DraftFormSubmitResult;

function errorText(errors: readonly unknown[]): string {
  return errors
    .map((error) => {
      if (typeof error === 'string') return error;
      if (typeof error === 'object' && error !== null && 'message' in error) {
        return String((error as { message?: unknown }).message ?? '');
      }
      return '';
    })
    .join(', ');
}

function Inner({ onSubmit, draftKey = 'user-form' }: { onSubmit: Submit; draftKey?: string }): React.JSX.Element {
  const { form, isDirty, restored, serverMessage } = useDraftForm({
    draftKey,
    schema,
    defaultValues: DEFAULT_VALUES,
    onSubmit,
    route: '/en/users/new',
  });
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <form.Field name="name">
        {(field) => (
          <div>
            <label htmlFor="name">Name</label>
            <input
              id="name"
              value={field.state.value}
              onChange={(event) => field.handleChange(event.target.value)}
              onBlur={field.handleBlur}
            />
            {field.state.meta.errors.length > 0 && (
              <p role="alert">{errorText(field.state.meta.errors)}</p>
            )}
          </div>
        )}
      </form.Field>
      <form.Field name="seats">
        {(field) => (
          <div>
            <label htmlFor="seats">Seats</label>
            <input
              id="seats"
              value={field.state.value}
              onChange={(event) => field.handleChange(event.target.value)}
              onBlur={field.handleBlur}
            />
            {field.state.meta.errors.length > 0 && (
              <p role="alert">{errorText(field.state.meta.errors)}</p>
            )}
          </div>
        )}
      </form.Field>
      <button type="submit">Save</button>
      <span data-testid="dirty">{String(isDirty)}</span>
      <span data-testid="restored">{String(restored)}</span>
      {serverMessage !== null && <p role="status">{serverMessage}</p>}
    </form>
  );
}

function renderForm(onSubmit: Submit, draftKey = 'user-form') {
  return render(
    <PrincipalProvider value="admin-1">
      <Inner onSubmit={onSubmit} draftKey={draftKey} />
    </PrincipalProvider>,
  );
}

beforeEach(() => {
  window.sessionStorage.clear();
  authCoordinator.setPrincipal(null);
  authCoordinator.setPrincipal('admin-1');
});

afterEach(() => {
  cleanup();
  authCoordinator.setPrincipal(null);
  window.sessionStorage.clear();
});

describe('the shared draft form', () => {
  it('saves the typed values as a sanitized draft and reports the form dirty', async () => {
    renderForm(vi.fn());

    expect(screen.getByTestId('dirty').textContent).toBe('false');
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Ada' } });

    await waitFor(() => {
      const raw = window.sessionStorage.getItem(`${DRAFT_PREFIX}user-form`);
      expect(raw).toContain('Ada');
    });
    expect(screen.getByTestId('dirty').textContent).toBe('true');
    const draft = authCoordinator.readDraft<{ name: string; seats: string }>('user-form', 'admin-1');
    expect(draft?.route).toBe('/en/users/new');
    expect(draft?.data).toMatchObject({ name: 'Ada', seats: '1' });
  });

  it('restores a draft for the signed-in admin into the fields', async () => {
    authCoordinator.saveDraft('user-form', { name: 'Restored', seats: '3' }, '/en/users/new');
    renderForm(vi.fn());

    await waitFor(() => expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Restored'));
    expect((screen.getByLabelText('Seats') as HTMLInputElement).value).toBe('3');
    expect(screen.getByTestId('restored').textContent).toBe('true');
    expect(window.sessionStorage.getItem(`${DRAFT_PREFIX}user-form`)).not.toBeNull();
  });

  it('validates with Zod, refuses an invalid submit and keeps the field message', async () => {
    const onSubmit = vi.fn();
    renderForm(onSubmit);

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Name is required'));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('submits the coerced value the schema produces and clears the draft on success', async () => {
    const onSubmit = vi.fn(async () => ({ success: true }));
    renderForm(onSubmit);

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Ada' } });
    fireEvent.change(screen.getByLabelText('Seats'), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ name: 'Ada', seats: 12 }));
    await waitFor(() => expect(window.sessionStorage.getItem(`${DRAFT_PREFIX}user-form`)).toBeNull());
  });

  it('maps a 422 server field error onto the named field and keeps the draft', async () => {
    const onSubmit = vi.fn(async (): Promise<DraftFormSubmitResult> => ({
      success: false,
      error: 'Could not save the user',
      fieldErrors: { fields: { name: 'Name is taken' } },
    }));
    renderForm(onSubmit);

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Ada' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Could not save the user'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Name is taken'));
    expect(window.sessionStorage.getItem(`${DRAFT_PREFIX}user-form`)).toContain('Ada');
  });
});
