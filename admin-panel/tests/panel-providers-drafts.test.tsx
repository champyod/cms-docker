// @vitest-environment happy-dom
import { StrictMode } from 'react';
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PanelProviders } from '@/components/providers/PanelProviders';
import { DRAFT_PREFIX, authCoordinator } from '@/lib/auth/authCoordinator';

function renderShell(adminId: string) {
  return render(
    <StrictMode>
      <PanelProviders adminId={adminId}>
        <span>shell</span>
      </PanelProviders>
    </StrictMode>,
  );
}

beforeEach(() => {
  window.sessionStorage.clear();
  authCoordinator.setPrincipal(null);
});

afterEach(() => {
  cleanup();
  authCoordinator.setPrincipal(null);
  window.sessionStorage.clear();
});

describe('PanelProviders draft retention', () => {
  it('keeps the same admin draft through the StrictMode effect replay', async () => {
    authCoordinator.setPrincipal('admin-1');
    authCoordinator.saveDraft('profile', { name: 'Ada' });

    renderShell('admin-1');

    await waitFor(() => expect(authCoordinator.readDraft('profile')?.data).toEqual({ name: 'Ada' }));
    expect(window.sessionStorage.getItem(`${DRAFT_PREFIX}profile`)).not.toBeNull();
  });

  it('keeps the same admin draft when the shell unmounts for login and mounts again', async () => {
    authCoordinator.setPrincipal('admin-1');
    authCoordinator.saveDraft('profile', { name: 'Ada' });
    const first = renderShell('admin-1');

    first.unmount();

    expect(authCoordinator.readDraft('profile')?.data).toEqual({ name: 'Ada' });
    renderShell('admin-1');
    await waitFor(() => expect(authCoordinator.readDraft('profile')?.data).toEqual({ name: 'Ada' }));
  });

  it('scrubs the previous admin draft when a different admin signs in', async () => {
    authCoordinator.setPrincipal('admin-1');
    authCoordinator.saveDraft('profile', { name: 'Ada' });

    renderShell('admin-2');

    await waitFor(() => expect(authCoordinator.readDraft('profile')).toBeNull());
    expect(window.sessionStorage.getItem(`${DRAFT_PREFIX}profile`)).toBeNull();
  });
});
