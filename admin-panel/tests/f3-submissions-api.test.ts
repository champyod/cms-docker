import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  loadSubmissionEvaluation,
  loadSubmissionJudgingState,
  loadSubmissionLogs,
  loadSubmissionPrevious,
  loadSubmissionResults,
  loadSubmissionSource,
  loadSubmissionSummary,
  loadSubmissionTestcaseDetail,
} from '@/lib/api/server/submissions';
import { getSubmissionTestcaseDetail } from '@/lib/api/submissions';

vi.mock('next/headers', () => ({
  cookies: async () => ({ getAll: () => [{ name: 'session', value: 'submission-cookie' }] }),
  headers: async () => new Headers({ 'x-request-id': 'req-submission', 'x-locale': 'en' }),
}));

const SUMMARY = {
  id: 19,
  timestamp: '2026-02-03T04:05:06.000Z',
  language: 'cpp',
  comment: '',
  official: false,
  user: { id: 3, username: 'ada', firstName: null, lastName: null },
  contest: null,
  task: { id: 5, name: 'sum', title: 'Sum' },
  capabilities: { canUpdate: true, canRecompute: false, canDownload: false, canMoveLane: false },
};

const RESULTS = {
  submissionId: 19,
  results: [
    {
      datasetId: 1,
      compilationOutcome: 'ok',
      evaluationOutcome: 'ok',
      compilationTime: 0.4,
      compilationMemoryBytes: 1024,
      score: 1,
      publicScore: 1,
      scoredAt: '2026-02-03T04:06:00.000Z',
    },
  ],
  files: [{ id: 7, filename: 'sum.cpp', digest: 'abc' }],
};

const LOGS = {
  submissionId: 19,
  compilationOutcome: 'ok',
  compilationText: ['Compiled'],
  compilationStdout: '',
  compilationStderr: null,
};

const EVALUATION = {
  submissionId: 19,
  evaluations: [
    {
      id: 1,
      datasetId: 1,
      testcaseId: 2,
      testcaseName: 'test-2',
      outcome: '1.0',
      text: ['ok'],
      executionTime: 0.5,
      executionMemory: '1048576',
    },
  ],
};

const PREVIOUS = {
  submissionId: 7,
  timestamp: '2026-02-02T04:05:06.000Z',
  source: {
    submissionId: 7,
    language: 'cpp',
    sourceReadable: true,
    filename: 'prev.cpp',
    digest: 'def',
  },
};

const JUDGING = { phase: 'done', totalScore: 2 };

const SOURCE_READABLE = {
  submissionId: 19,
  language: 'cpp',
  sourceReadable: true,
  filename: 'sum.cpp',
  digest: 'abc',
};

const SOURCE_HIDDEN = { submissionId: 19, language: 'cpp', sourceReadable: false };

const TESTCASE_READABLE = {
  submissionId: 19,
  testcaseId: 2,
  testcaseName: 'test-2',
  output: null,
  testcaseReadable: true,
  input: '1 2\n',
  expectedOutput: '3\n',
};

const TESTCASE_HIDDEN = {
  submissionId: 19,
  testcaseId: 2,
  testcaseName: 'test-2',
  output: null,
  testcaseReadable: false,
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

describe('the submission record API contracts and loaders', () => {
  it('loads the summary with the forwarded cookie', async () => {
    fetchStub.mockResolvedValue(reply({ success: true, ...SUMMARY }));

    expect(await loadSubmissionSummary(19)).toEqual(SUMMARY);
    const [url, init] = fetchStub.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://cms-admin-api:8889/api/submissions/19/summary');
    expect((init.headers as Record<string, string>).Cookie).toBe('session=submission-cookie');
    expect((init.headers as Record<string, string>)['X-Request-Id']).toBe('req-submission');
  });

  const resources: Array<{
    resource: string;
    payload: Record<string, unknown>;
    load: () => Promise<unknown>;
  }> = [
    { resource: 'results', payload: RESULTS, load: () => loadSubmissionResults(19) },
    { resource: 'logs', payload: LOGS, load: () => loadSubmissionLogs(19) },
    { resource: 'evaluation', payload: EVALUATION, load: () => loadSubmissionEvaluation(19) },
    { resource: 'previous', payload: PREVIOUS, load: () => loadSubmissionPrevious(19) },
    { resource: 'judging-state', payload: JUDGING, load: () => loadSubmissionJudgingState(19) },
    { resource: 'source', payload: SOURCE_READABLE, load: () => loadSubmissionSource(19) },
  ];

  it.each(resources)('loads the $resource endpoint and strips the envelope', async ({ resource, payload, load }) => {
    fetchStub.mockResolvedValue(reply({ success: true, ...payload }));

    expect(await load()).toEqual(payload);
    expect(fetchStub.mock.calls[0][0]).toBe(`http://cms-admin-api:8889/api/submissions/19/${resource}`);
  });

  it.each(resources)('returns null when the $resource read answers 404', async ({ load }) => {
    fetchStub.mockResolvedValue(reply({ success: false, error: 'Not found' }, 404));
    expect(await load()).toBeNull();
  });

  it('keeps the hidden source union branch when the file is withheld', async () => {
    fetchStub.mockResolvedValue(reply({ success: true, ...SOURCE_HIDDEN }));
    expect(await loadSubmissionSource(19)).toEqual(SOURCE_HIDDEN);
  });

  it('loads the testcase detail on the server and the client', async () => {
    fetchStub
      .mockResolvedValueOnce(reply({ success: true, ...TESTCASE_READABLE }))
      .mockResolvedValueOnce(reply({ success: true, ...TESTCASE_HIDDEN }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Testcase not found for this submission' }, 404))
      .mockResolvedValueOnce(reply({ success: true, ...TESTCASE_READABLE }))
      .mockResolvedValueOnce(reply({ success: false, error: 'Testcase not found for this submission' }, 404));

    expect(await loadSubmissionTestcaseDetail(19, 2)).toEqual(TESTCASE_READABLE);
    expect(fetchStub.mock.calls[0][0]).toBe('http://cms-admin-api:8889/api/submissions/19/testcase/2');
    expect(await loadSubmissionTestcaseDetail(19, 2)).toEqual(TESTCASE_HIDDEN);
    expect(await loadSubmissionTestcaseDetail(19, 2)).toBeNull();

    expect(await getSubmissionTestcaseDetail(19, 2)).toEqual(TESTCASE_READABLE);
    expect(fetchStub.mock.calls[3][0]).toBe('/api/submissions/19/testcase/2');
    await expect(getSubmissionTestcaseDetail(19, 2)).rejects.toThrow('Testcase not found for this submission');
  });

  it('throws loudly when a submission payload breaks the contract', async () => {
    fetchStub.mockResolvedValue(reply({ success: true, ...SUMMARY, official: 'yes' }));
    await expect(loadSubmissionSummary(19)).rejects.toThrow(/did not match its contract/);
  });
});
