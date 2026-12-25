import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  emptyToNull,
  emptyToUndefined,
  isoDateTime,
  isoDateTimeOptional,
  listQuerySchema,
  liveEnvelopeSchema,
  optionalTrimmedString,
  toIsoDateTime,
  wholeNumber,
} from '@/lib/api/contracts';

describe('the shared API contracts', () => {
  it('clears the empty string an HTML input hands back', () => {
    expect(emptyToUndefined('')).toBeUndefined();
    expect(emptyToUndefined('value')).toBe('value');
    expect(emptyToNull('')).toBeNull();
    expect(optionalTrimmedString.parse('   ')).toBeUndefined();
    expect(optionalTrimmedString.parse('  hello  ')).toBe('hello');
  });

  it('normalises an ISO date and refuses a value it cannot read', () => {
    expect(toIsoDateTime('2026-12-25')).toBe('2026-12-25T00:00:00.000Z');
    expect(isoDateTime.parse('2026-12-25')).toBe('2026-12-25T00:00:00.000Z');
    expect(isoDateTimeOptional.parse('')).toBeUndefined();
    expect(() => isoDateTime.parse('not a date')).toThrow();
    expect(() => isoDateTime.parse('')).toThrow();
  });

  it('coerces the numeric strings a URL query carries', () => {
    expect(wholeNumber.parse('42')).toBe(42);
    expect(() => wholeNumber.parse('')).toThrow();
    expect(listQuerySchema.parse({}).page).toBe(1);
    expect(listQuerySchema.parse({}).perPage).toBe(20);
    expect(listQuerySchema.parse({ page: '3', perPage: '50', search: '' })).toEqual({
      page: 3,
      perPage: 50,
      search: undefined,
    });
  });

  it('validates a live envelope against its frame schema', () => {
    const envelope = liveEnvelopeSchema(z.object({ count: z.number() }));
    expect(envelope.parse({ readAt: '2026-12-25T00:00:00.000Z', frame: { count: 2 } })).toEqual({
      readAt: '2026-12-25T00:00:00.000Z',
      frame: { count: 2 },
    });
    expect(() => envelope.parse({ readAt: 'yesterday', frame: { count: 2 } })).toThrow();
    expect(() => envelope.parse({ readAt: '2026-12-25T00:00:00.000Z', frame: { count: 'two' } })).toThrow();
  });
});
