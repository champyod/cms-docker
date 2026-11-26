// @vitest-environment happy-dom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusPill, statusTone } from '@/components/core/StatusPill';

/**
 * The tone map is the one place a status string becomes a colour. A string it does not know falls
 * to `red`, so a state that means "fine" and was never added reads as a failure. These cases pin
 * the map: a status the panel actually renders resolves to the tone its meaning names.
 */
describe('status tone', () => {
  it.each([
    ['healthy', 'emerald'],
    ['running', 'emerald'],
    ['ready', 'emerald'],
    ['online', 'emerald'],
    ['connected', 'emerald'],
    ['busy', 'amber'],
    ['unhealthy', 'amber'],
    ['idle', 'blue'],
    ['starting', 'blue'],
    ['disconnected', 'red'],
    ['offline', 'red'],
    ['stopped', 'red'],
    ['unknown', 'slate'],
  ])('reads %s as %s', (status, tone) => {
    expect(statusTone(status)).toBe(tone);
  });

  it('renders a ready pair as a success tone, not a failure', () => {
    render(<StatusPill status="ready" />);
    const label = screen.getByText('READY');
    // The success tone is the one that carries the success token, whatever its name.
    expect(label.className).toContain('text-success');
  });
});
