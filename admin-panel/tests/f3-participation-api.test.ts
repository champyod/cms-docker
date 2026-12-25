import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  getParticipationDetails,
  revealParticipationPassword,
  sendMessage,
  updateParticipation,
} from '@/lib/api/participations';

const DETAILS = {
  id: 5,
  contest_id: 3,
  user_id: 9,
  team_id: 2,
  hidden: false,
  unrestricted: false,
  delay_time_seconds: 0,
  extra_time_seconds: 60,
  starting_time: '2026-09-01T10:00',
  ip_string: '203.0.113.5',
};

let fetchStub: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchStub = vi.fn();
  vi.stubGlobal('fetch', fetchStub);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('the participation edit client endpoints', () => {
  it('reads the participation details with 404 as null and other refusals as errors', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, ...DETAILS }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Not found' }, 404))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403));

    expect(await getParticipationDetails(5)).toEqual(DETAILS);
    expect(fetchStub.mock.calls[0][0]).toBe('/api/participations/5/details');
    expect(await getParticipationDetails(5)).toBeNull();
    await expect(getParticipationDetails(5)).rejects.toThrow('Forbidden');
  });

  it('updates the participation and maps a refusal', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Invalid IP or CIDR' }, 400));

    expect(
      await updateParticipation(5, {
        hidden: true,
        extra_time_seconds: 60,
        starting_time: '2026-09-01T10:00',
        password: 'secret',
        passwordKind: 'bcrypt',
      }),
    ).toEqual({ success: true });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/participations/5');
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe('PUT');
    expect(JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body))).toEqual({
      hidden: true,
      extra_time_seconds: 60,
      starting_time: '2026-09-01T10:00',
      password: 'secret',
      passwordKind: 'bcrypt',
    });

    expect(await updateParticipation(5, { ip: 'bad' })).toEqual({
      success: false,
      error: 'Invalid IP or CIDR',
    });
  });

  it('reveals the password marker and sends a message', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, kind: 'bcrypt' }))
      .mockResolvedValueOnce(reply({ success: true, kind: 'plaintext', value: 'hunter2' }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403))
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Send failed' }, 400));

    expect(await revealParticipationPassword(5)).toEqual({ success: true, kind: 'bcrypt' });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/participations/5/password-reveal');
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe('POST');
    expect(await revealParticipationPassword(5)).toEqual({
      success: true,
      kind: 'plaintext',
      value: 'hunter2',
    });
    expect(await revealParticipationPassword(5)).toEqual({ success: false, error: 'Forbidden' });

    expect(await sendMessage(5, { subject: 'Welcome', text: 'Good luck' })).toEqual({ success: true });
    expect(fetchStub.mock.calls[3][0]).toBe('/api/participations/5/messages');
    expect((fetchStub.mock.calls[3][1] as RequestInit).method).toBe('POST');
    expect(JSON.parse(String((fetchStub.mock.calls[3][1] as RequestInit).body))).toEqual({
      subject: 'Welcome',
      text: 'Good luck',
    });
    expect(await sendMessage(5, { subject: 'Welcome', text: 'Good luck' })).toEqual({
      success: false,
      error: 'Send failed',
    });
  });
});
