// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

import { SubmissionResultsTab } from '@/components/submissions/SubmissionResultsTab';
import { DictionaryProvider } from '@/components/providers/DictionaryProvider';
import type { Dictionary } from '@/lib/dictionary';
import type { SubmissionResultsModel } from '@/lib/api/contracts';
import en from '@/dictionaries/en.json';

vi.mock('@/lib/api/submissions', () => ({
  getSubmissionTestcaseDetail: vi.fn(async () => ({
    submissionId: 9,
    testcaseId: 2,
    testcaseName: 'case-2',
    output: '42',
    testcaseReadable: true,
    input: '6 7',
    expectedOutput: '42',
  })),
}));

const model: SubmissionResultsModel = {
  submissionId: 9,
  files: [{ id: 1, filename: 'main.cpp', digest: 'abc' }],
  results: [{
    datasetId: 1,
    compilationOutcome: 'ok',
    evaluationOutcome: 'ok',
    compilationTime: 0.2,
    compilationMemoryBytes: 100,
    score: 60,
    publicScore: 60,
    scoredAt: '2026-01-01T00:00:00Z',
  }],
};

const evaluations = [{
  id: 1,
  datasetId: 1,
  testcaseId: 2,
  testcaseName: 'case-2',
  outcome: 'fail',
  text: [],
  executionTime: 1,
  executionMemory: '10 MB',
}];

afterEach(() => cleanup());

function renderTab(): void {
  render(
    <DictionaryProvider dict={en as unknown as Dictionary}>
      <SubmissionResultsTab model={model} evaluations={evaluations} />
    </DictionaryProvider>,
  );
}

describe('submission results worktable', () => {
  it('shows the full-width testcase table with a time length meter', () => {
    renderTab();
    expect(screen.getByRole('table', { name: 'Testcase results' })).toBeTruthy();
    expect(screen.getByText('case-2')).toBeTruthy();
    expect(screen.getByText('1.000 s')).toBeTruthy();
  });

  it('opens the 1024 dialog with input, expected and actual, and Esc returns focus', async () => {
    renderTab();
    const row = screen.getByRole('button', { name: 'case-2' });
    row.focus();
    fireEvent.click(row);
    await waitFor(() => expect(screen.getByText('6 7')).toBeTruthy());
    expect(screen.getAllByText('42')).toHaveLength(2);
    expect(screen.getAllByText('main.cpp')).toHaveLength(2);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(row);
  });
});
