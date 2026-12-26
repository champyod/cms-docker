// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  saveRankingCredits: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock('@/lib/api/ranking', () => ({ saveRankingCredits: mocks.saveRankingCredits }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mocks.refresh, push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/en/ranking/credits',
  useSearchParams: () => new URLSearchParams(),
}));

import en from '@/dictionaries/en.json';
import { RankingCreditsForm } from '@/components/ranking/RankingCreditsForm';

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe('the ranking credits form', () => {
  it('submits the edited credit list and refreshes on success', async () => {
    mocks.saveRankingCredits.mockResolvedValue({ success: true });
    render(<RankingCreditsForm copy={en.ranking.credits} initialCredits="[]" />);

    fireEvent.change(screen.getByLabelText(en.ranking.credits.field), {
      target: { value: '[{"name":"Ada"}]' },
    });
    fireEvent.click(screen.getByRole('button', { name: en.ranking.credits.save }));

    await waitFor(() => expect(mocks.saveRankingCredits).toHaveBeenCalledWith('[{"name":"Ada"}]'));
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
  });

  it('keeps the refusal inline and does not refresh', async () => {
    mocks.saveRankingCredits.mockResolvedValue({
      success: false,
      error: 'the credit list must be valid JSON',
    });
    render(<RankingCreditsForm copy={en.ranking.credits} initialCredits="[]" />);

    fireEvent.click(screen.getByRole('button', { name: en.ranking.credits.save }));

    await waitFor(() =>
      expect(screen.getByText('the credit list must be valid JSON')).not.toBeNull(),
    );
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
});
