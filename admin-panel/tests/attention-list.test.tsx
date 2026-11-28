import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { AttentionList } from '@/components/dashboard/AttentionList';

const ITEMS = [
  { id: 'pending', value: 12, sentence: 'Answers to check', detail: 'oldest 18m', action: 'Review' },
  { id: 'questions', value: 2, sentence: 'Questions waiting', action: 'Open' },
] as const;

const GROUPS = [
  { id: 'contest', label: 'Contest', items: ITEMS },
  {
    id: 'security',
    label: 'Security',
    items: [
      { id: 'lockouts', value: 3, sentence: 'Accounts locked out', detail: 'oldest 40m', action: 'Unlock' },
    ],
  },
  { id: 'administration', label: 'Administration', items: [] },
] as const;

describe('AttentionList', () => {
  it('renders the size, the work, its age and its action', () => {
    const markup = renderToStaticMarkup(<AttentionList title="Needs attention" groups={GROUPS} />);
    expect(markup).toContain('12');
    expect(markup).toContain('Answers to check');
    expect(markup).toContain('oldest 18m');
    expect(markup).toContain('Review');
  });

  it('keeps each item under its domain and omits an empty domain', () => {
    const markup = renderToStaticMarkup(<AttentionList title="Needs attention" groups={GROUPS} />);
    expect(markup.indexOf('Contest')).toBeLessThan(markup.indexOf('Answers to check'));
    expect(markup.indexOf('Answers to check')).toBeLessThan(markup.indexOf('Security'));
    expect(markup.indexOf('Security')).toBeLessThan(markup.indexOf('Accounts locked out'));
    expect(markup).not.toContain('Administration');
  });

  it('uses no status blob beside the sentence', () => {
    const markup = renderToStaticMarkup(<AttentionList title="Needs attention" groups={GROUPS} />);
    expect(markup).not.toContain('aria-hidden="true"');
    expect(markup).not.toMatch(/bg-(success|warning|destructive|info)/);
  });

  it('renders nothing when no domain has work waiting', () => {
    expect(
      renderToStaticMarkup(
        <AttentionList
          title="Needs attention"
          groups={[{ id: 'contest', label: 'Contest', items: [] }]}
        />,
      ),
    ).toBe('');
  });
});
