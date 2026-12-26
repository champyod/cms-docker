// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ResumeConfirmBar } from '@/components/core/ResumeConfirmBar';

afterEach(cleanup);

function renderBar(overrides: Partial<Parameters<typeof ResumeConfirmBar>[0]> = {}) {
  const onConfirm = vi.fn();
  const onDiscard = vi.fn();
  render(
    <ResumeConfirmBar
      title="Interrupted edit restored"
      description="Team Alpha was not saved. Review the fields and confirm to save."
      confirmLabel="Resume and confirm"
      discardLabel="Discard"
      onConfirm={onConfirm}
      onDiscard={onDiscard}
      {...overrides}
    />,
  );
  return { onConfirm, onDiscard };
}

describe('the interrupted write bar', () => {
  it('shows the title and the consequence once, with exactly two actions', () => {
    renderBar();
    expect(screen.getByText('Interrupted edit restored')).toBeTruthy();
    expect(screen.getByText(/Team Alpha was not saved/)).toBeTruthy();
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Resume and confirm',
      'Discard',
    ]);
  });

  it('never replays the write on render', () => {
    const { onConfirm } = renderBar();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('runs the write only on the primary action and discards on the dismiss', () => {
    const { onConfirm, onDiscard } = renderBar();
    fireEvent.click(screen.getByRole('button', { name: 'Resume and confirm' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onDiscard).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(onDiscard).toHaveBeenCalledTimes(1);
  });
});
