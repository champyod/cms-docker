import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createAnnouncement,
  deleteAnnouncement,
  getAnnouncements,
  getQuestions,
  ignoreQuestion,
  replyToQuestion,
  unignoreQuestion,
} from '@/lib/api/communications';

const ANNOUNCEMENT = {
  id: 12,
  subject: 'Round 1',
  text: 'Starts at 10:00',
  timestamp: '2026-09-01T10:00:00.000Z',
  admins: { username: 'root' },
};

const QUESTION = {
  id: 9,
  subject: 'Scoring',
  text: 'How is it scored?',
  ignored: false,
  reply_timestamp: null,
  reply_subject: null,
  reply_text: null,
  resolution_kind: null,
  question_timestamp: '2026-09-01T10:00:00.000Z',
  participations: { users: { username: 'ada' } },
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

describe('the contest communications client endpoints', () => {
  it('reads announcements for a contest and creates and deletes them', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, announcements: [ANNOUNCEMENT] }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403))
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Insufficient field permissions' }, 403))
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Announcement not found' }, 404));

    expect(await getAnnouncements(3)).toEqual([ANNOUNCEMENT]);
    expect(fetchStub.mock.calls[0][0]).toBe('/api/announcements?contestId=3');
    await expect(getAnnouncements(3)).rejects.toThrow('Forbidden');

    expect(await createAnnouncement(3, { subject: 'Round 1', text: 'Starts at 10:00' })).toEqual({
      success: true,
    });
    expect(fetchStub.mock.calls[2][0]).toBe('/api/announcements');
    expect((fetchStub.mock.calls[2][1] as RequestInit).method).toBe('POST');
    expect(JSON.parse(String((fetchStub.mock.calls[2][1] as RequestInit).body))).toEqual({
      contestId: 3,
      subject: 'Round 1',
      text: 'Starts at 10:00',
    });
    expect(await createAnnouncement(3, { subject: 'Round 1', text: 'x' })).toEqual({
      success: false,
      error: 'Insufficient field permissions',
    });

    expect(await deleteAnnouncement(12)).toEqual({ success: true });
    expect(fetchStub.mock.calls[4][0]).toBe('/api/announcements/12');
    expect((fetchStub.mock.calls[4][1] as RequestInit).method).toBe('DELETE');
    expect(await deleteAnnouncement(12)).toEqual({ success: false, error: 'Announcement not found' });
  });

  it('reads questions for a contest and replies, ignores and unignores them', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, questions: [QUESTION] }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403))
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Question not found' }, 404))
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Denied' }, 403));

    expect(await getQuestions(3)).toEqual([QUESTION]);
    expect(fetchStub.mock.calls[0][0]).toBe('/api/questions?contestId=3');
    await expect(getQuestions(3)).rejects.toThrow('Forbidden');

    expect(
      await replyToQuestion(9, {
        reply_subject: 'Scoring',
        reply_text: 'By subtasks.',
        resolution_kind: 'clarification_needed',
      }),
    ).toEqual({ success: true });
    expect(fetchStub.mock.calls[2][0]).toBe('/api/questions/9/reply');
    expect((fetchStub.mock.calls[2][1] as RequestInit).method).toBe('POST');
    expect(JSON.parse(String((fetchStub.mock.calls[2][1] as RequestInit).body))).toEqual({
      reply_subject: 'Scoring',
      reply_text: 'By subtasks.',
      resolution_kind: 'clarification_needed',
    });
    expect(
      await replyToQuestion(9, { reply_subject: 'Scoring', reply_text: 'By subtasks.' }),
    ).toEqual({ success: false, error: 'Question not found' });

    expect(await ignoreQuestion(9)).toEqual({ success: true });
    expect(fetchStub.mock.calls[4][0]).toBe('/api/questions/9/ignore');
    expect((fetchStub.mock.calls[4][1] as RequestInit).method).toBe('POST');

    expect(await unignoreQuestion(9)).toEqual({ success: true });
    expect(fetchStub.mock.calls[5][0]).toBe('/api/questions/9/unignore');
    expect(await unignoreQuestion(9)).toEqual({ success: false, error: 'Denied' });
  });
});
