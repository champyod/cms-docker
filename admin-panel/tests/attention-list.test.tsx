import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { AttentionList } from '@/components/dashboard/AttentionList';

const ITEMS = [
  { id: 'pending', value: 12, sentence: 'Answers to check', detail: 'oldest 18m', action: 'Review' },
  { id: 'questions', value: 2, sentence: 'Questions waiting', action: 'Open' },
] as const;

describe('AttentionList', () => {
  it('renders the size, the work, its age and its action', () => {
    const markup = renderToStaticMarkup(<AttentionList title="Needs attention" items={ITEMS} />);
    expect(markup).toContain('12');
    expect(markup).toContain('Answers to check');
    expect(markup).toContain('oldest 18m');
    expect(markup).toContain('Review');
  });

  it('uses no status blob beside the sentence', () => {
    const markup = renderToStaticMarkup(<AttentionList title="Needs attention" items={ITEMS} />);
    expect(markup).not.toContain('aria-hidden="true"');
    expect(markup).not.toMatch(/bg-(success|warning|destructive|info)/);
  });

  it('renders nothing when there is no work waiting', () => {
    expect(renderToStaticMarkup(<AttentionList title="Needs attention" items={[]} />)).toBe('');
  });
});
