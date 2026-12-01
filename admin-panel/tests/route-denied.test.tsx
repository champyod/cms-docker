// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

import AuthenticatedError from '@/app/[locale]/(authenticated)/error';
import { DictionaryProvider } from '@/components/providers/DictionaryProvider';
import { RouteDeniedError } from '@/lib/navigation/route-denied';
import en from '@/dictionaries/en.json';

afterEach(cleanup);

describe('a withheld route (topic 23d-where)', () => {
  it('renders the veiled page with the stamp instead of a 404', () => {
    const { container } = render(
      <DictionaryProvider dict={en}>
        <AuthenticatedError error={new RouteDeniedError('security.patching')} reset={() => undefined} />
      </DictionaryProvider>,
    );
    expect(container.querySelector('[data-denied-page]')).not.toBeNull();
    expect(screen.getByText(en.states.behindTheRope)).toBeTruthy();
    expect(container.textContent?.toLowerCase()).not.toContain('permission');
  });

  it('does not dress a real crash as a denial', () => {
    const { container } = render(
      <DictionaryProvider dict={en}>
        <AuthenticatedError error={new Error('database did not answer')} reset={() => undefined} />
      </DictionaryProvider>,
    );
    expect(container.querySelector('[data-denied-page]')).toBeNull();
    expect(screen.getByText('Something went wrong')).toBeTruthy();
  });

  it('keeps the typed error for the boundary to recognise', () => {
    const error = new RouteDeniedError('administration.groups');
    expect(error).toBeInstanceOf(Error);
    expect(error.status).toBe(403);
    expect(error.name).toBe('RouteDeniedError');
  });
});
