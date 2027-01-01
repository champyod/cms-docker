// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import { DictionaryProvider } from '@/components/providers/DictionaryProvider';
import {
  ContestSaveActions,
  ContestSaveProvider,
  ContestTitleWithSaveState,
  useRegisterContestSave,
} from '@/components/contests/contest-detail/ContestSaveContext';
import type { Dictionary } from '@/lib/dictionary';
import en from '@/dictionaries/en.json';

const save = vi.fn(async () => {});
const discard = vi.fn();

function DraftTab(): React.JSX.Element {
  useRegisterContestSave({ dirty: true, saving: false, save, discard });
  return <div>draft</div>;
}

afterEach(() => {
  cleanup();
  save.mockClear();
  discard.mockClear();
});

function renderHeader(): void {
  render(
    <DictionaryProvider dict={en as unknown as Dictionary}>
      <ContestSaveProvider>
        <ContestTitleWithSaveState name="Contest Seven" />
        <ContestSaveActions />
        <DraftTab />
      </ContestSaveProvider>
    </DictionaryProvider>,
  );
}

describe('contest record header save', () => {
  it('shows the unsaved marker and the page-level Discard and Save actions', () => {
    renderHeader();
    expect(screen.getByText('Contest Seven')).toBeTruthy();
    expect(screen.getByText(en.contests.recordSave.unsaved)).toBeTruthy();
    expect(screen.getByRole('button', { name: en.contests.recordSave.discard })).toBeTruthy();
    expect(screen.getByRole('button', { name: en.contests.recordSave.save })).toBeTruthy();
  });

  it('routes the header actions to the active tab', async () => {
    renderHeader();
    fireEvent.click(screen.getByRole('button', { name: en.contests.recordSave.discard }));
    fireEvent.click(screen.getByRole('button', { name: en.contests.recordSave.save }));
    expect(discard).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  });
});
