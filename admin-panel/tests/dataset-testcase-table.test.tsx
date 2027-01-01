// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import { DatasetTestcaseTable } from '@/components/tasks/DatasetTestcaseTable';

afterEach(() => cleanup());

const rows = Array.from({ length: 60 }, (_, index) => ({
  id: index + 1,
  codename: `case-${index + 1}`,
  public: index % 2 === 0,
  subtask: index < 30 ? 'S1' : 'S2',
}));

describe('dataset testcase table', () => {
  it('paginates testcases at 50 per page with an announced range', () => {
    render(<DatasetTestcaseTable testcases={rows} onTogglePublic={() => {}} onDeleteTestcase={() => {}} />);
    expect(screen.getByText('Showing 1–50 of 60')).toBeTruthy();
    expect(screen.getByText('case-50')).toBeTruthy();
    expect(screen.queryByText('case-51')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Showing 51–60 of 60')).toBeTruthy();
    expect(screen.getByText('case-51')).toBeTruthy();
  });

  it('shows a 100% stacked subtask bar for two broad subtasks', () => {
    render(<DatasetTestcaseTable testcases={rows} onTogglePublic={() => {}} onDeleteTestcase={() => {}} />);
    expect(screen.getByRole('img', { name: 'Subtask points' })).toBeTruthy();
  });
});
