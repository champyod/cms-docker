import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  applyCommentToSubmissionIds,
  applyCommentToSubmissions,
  previewBatchRecalculation,
  previewCommentApplication,
  previewCommentApplicationByIds,
  previewRecalculationByIds,
  recalculateSubmission,
  recalculateSubmissionIds,
  recalculateSubmissions,
  setSubmissionOfficial,
  toggleSubmissionOfficial,
  updateSubmissionComment,
} from '@/lib/api/submissions';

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

function bodyOf(callIndex: number): unknown {
  return JSON.parse(String((fetchStub.mock.calls[callIndex][1] as RequestInit).body));
}

describe('the submission write client endpoints', () => {
  it('saves a comment and toggles or sets the official flag', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403))
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(reply({ success: true }))
      .mockResolvedValueOnce(reply({ success: true, updated: 2 }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Denied' }, 403));

    expect(await updateSubmissionComment(19, 'Looks good')).toEqual({ success: true });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/submissions/19/comment');
    expect(bodyOf(0)).toEqual({ comment: 'Looks good' });
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe('POST');

    expect(await updateSubmissionComment(19, 'x')).toEqual({ success: false, error: 'Forbidden' });

    expect(await toggleSubmissionOfficial(19)).toEqual({ success: true });
    expect(fetchStub.mock.calls[2][0]).toBe('/api/submissions/19/official');
    expect(bodyOf(2)).toEqual({});

    expect(await toggleSubmissionOfficial(19, 'duplicate')).toEqual({ success: true });
    expect(bodyOf(3)).toEqual({ reason: 'duplicate' });

    expect(await setSubmissionOfficial([1, 2], true)).toEqual({ success: true, updated: 2 });
    expect(fetchStub.mock.calls[4][0]).toBe('/api/submissions/batch/official');
    expect(bodyOf(4)).toEqual({ ids: [1, 2], official: true });

    expect(await setSubmissionOfficial([1], false)).toEqual({ success: false, error: 'Denied', updated: 0 });
  });

  it('runs a single recalculation with the reason and returns the outcome fields', async () => {
    fetchStub
      .mockResolvedValueOnce(
        reply({ success: true, message: 'Requeued', datasetId: 2, timedOut: false }),
      )
      .mockResolvedValueOnce(reply({ success: false, error: 'A reason is required for every recalculation' }, 400));

    expect(await recalculateSubmission(19, 'score', { reason: 'Rejudge' })).toEqual({
      success: true,
      message: 'Requeued',
      datasetId: 2,
      timedOut: false,
    });
    expect(fetchStub.mock.calls[0][0]).toBe('/api/submissions/19/recalculate');
    expect(bodyOf(0)).toEqual({ type: 'score', options: { reason: 'Rejudge' } });

    expect(await recalculateSubmission(19, 'full', { reason: '' })).toEqual({
      success: false,
      error: 'A reason is required for every recalculation',
    });
  });

  it('previews and runs the batch recalculation over a scope and over ids', async () => {
    const preview = { matched: 5, willProcess: 5, capped: false, limit: 200 };
    const report = {
      processed: 2,
      succeeded: 2,
      failed: 0,
      capped: false,
      outcomes: [{ submissionId: 1, ok: true, datasetId: 2 }],
    };
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, ...preview }))
      .mockResolvedValueOnce(reply({ success: true, ...preview }))
      .mockResolvedValueOnce(reply({ success: true, ...report }))
      .mockResolvedValueOnce(reply({ success: true, ...report }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403));

    expect(await previewBatchRecalculation({ contestId: 3, taskId: 5 })).toEqual(preview);
    expect(fetchStub.mock.calls[0][0]).toBe('/api/submissions/batch/recalculate/preview');
    expect(bodyOf(0)).toEqual({ kind: 'scope', scope: { contestId: 3, taskId: 5 } });

    expect(await previewRecalculationByIds([1, 2])).toEqual(preview);
    expect(bodyOf(1)).toEqual({ kind: 'ids', ids: [1, 2] });

    expect(await recalculateSubmissions({ contestId: 3 }, 'full', { reason: 'Rejudge' })).toEqual(report);
    expect(fetchStub.mock.calls[2][0]).toBe('/api/submissions/batch/recalculate');
    expect(bodyOf(2)).toEqual({
      kind: 'scope',
      scope: { contestId: 3 },
      type: 'full',
      options: { reason: 'Rejudge' },
    });

    expect(await recalculateSubmissionIds([1, 2], 'evaluation', { reason: 'Rejudge' })).toEqual(report);
    expect(bodyOf(3)).toEqual({
      kind: 'ids',
      ids: [1, 2],
      type: 'evaluation',
      options: { reason: 'Rejudge' },
    });

    expect(await recalculateSubmissionIds([1, 2], 'score', { reason: 'Rejudge' })).toEqual({
      processed: 0,
      succeeded: 0,
      failed: 0,
      capped: false,
      outcomes: [],
      error: 'Forbidden',
    });
    await expect(previewBatchRecalculation({})).rejects.toThrow('Forbidden');
  });

  it('previews and applies the batch comment over a scope and over ids', async () => {
    const preview = { matched: 3, willProcess: 3, capped: false, limit: 200 };
    const report = {
      processed: 2,
      updated: 1,
      failed: 0,
      capped: false,
      outcomes: [
        { submissionId: 1, ok: true, changed: true },
        { submissionId: 2, ok: true, changed: false },
      ],
    };
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, ...preview }))
      .mockResolvedValueOnce(reply({ success: true, ...preview }))
      .mockResolvedValueOnce(reply({ success: true, ...report }))
      .mockResolvedValueOnce(reply({ success: true, ...report }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403))
      .mockResolvedValueOnce(reply({ success: false, error: 'Forbidden' }, 403));

    expect(await previewCommentApplication({ userId: 17 })).toEqual(preview);
    expect(fetchStub.mock.calls[0][0]).toBe('/api/submissions/batch/comment/preview');
    expect(bodyOf(0)).toEqual({ kind: 'scope', scope: { userId: 17 } });

    expect(await previewCommentApplicationByIds([1, 2])).toEqual(preview);
    expect(bodyOf(1)).toEqual({ kind: 'ids', ids: [1, 2] });

    expect(await applyCommentToSubmissions({ userId: 17 }, 'Checked')).toEqual(report);
    expect(fetchStub.mock.calls[2][0]).toBe('/api/submissions/batch/comment');
    expect(bodyOf(2)).toEqual({ kind: 'scope', scope: { userId: 17 }, comment: 'Checked' });

    expect(await applyCommentToSubmissionIds([1, 2], 'Checked')).toEqual(report);
    expect(bodyOf(3)).toEqual({ kind: 'ids', ids: [1, 2], comment: 'Checked' });

    expect(await applyCommentToSubmissionIds([1], 'Checked')).toEqual({
      processed: 0,
      updated: 0,
      failed: 0,
      capped: false,
      outcomes: [],
      error: 'Forbidden',
    });
    await expect(previewCommentApplicationByIds([1])).rejects.toThrow('Forbidden');
  });
});
