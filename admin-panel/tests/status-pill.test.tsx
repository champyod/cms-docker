import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { StatusPill, statusTone } from '@/components/core/StatusPill';

describe('statusTone', () => {
  it('maps connected states to emerald', () => {
    expect(statusTone('healthy')).toBe('emerald');
    expect(statusTone('online')).toBe('emerald');
  });
  it('maps transitional states away from red', () => {
    expect(statusTone('busy')).toBe('amber');
    expect(statusTone('starting')).toBe('blue');
  });
  it('falls back to red for stopped and unknown', () => {
    expect(statusTone('stopped')).toBe('red');
    expect(statusTone('mystery')).toBe('red');
  });
});

describe('StatusPill', () => {
  it('keeps the dot and the status word by default', () => {
    const markup = renderToStaticMarkup(<StatusPill status="running" />);
    // Topic 5: every corner square, so the dot is a square mark, never a circle.
    expect(markup).toContain('rounded-none');
    expect(markup).not.toContain('rounded-full');
    expect(markup).toContain('RUNNING');
  });

  it('can render the state as text without a dot', () => {
    const markup = renderToStaticMarkup(<StatusPill status="offline" label="Backup failed" showDot={false} />);
    expect(markup).not.toContain('rounded-none');
    expect(markup).toContain('Backup failed');
    expect(markup).toContain('text-destructive');
  });

  it('lets the row own the label size and case', () => {
    const markup = renderToStaticMarkup(
      <StatusPill status="offline" label="failed" showDot={false} labelClassName="text-sm normal-case" />,
    );
    expect(markup).toContain('text-sm');
    expect(markup).toContain('normal-case');
    expect(markup).not.toContain('text-xs');
    expect(markup).not.toContain('uppercase');
  });
});
