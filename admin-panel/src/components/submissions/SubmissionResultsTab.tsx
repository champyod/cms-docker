'use client';

import { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, FileCode, Loader2, XCircle } from 'lucide-react';

import { Card } from '@/components/core/Card';
import { EmptyState } from '@/components/core/EmptyState';
import { useFormatTimestamp } from '@/components/layout/TimezoneProvider';
import type { Dictionary } from '@/lib/dictionary';
import type { SubmissionJudgingPhase, SubmissionResultsModel } from '@/lib/api/contracts';
import { judgingPhaseLabelKey, judgingPhaseOf } from '@/lib/evaluation-read-model-judging';
import { useDictionary } from '@/hooks/useDictionary';
import { interpolate } from '@/lib/interpolate';
import { cn } from '@/lib/utils';

import { SubmissionFileActions } from './SubmissionFileActions';
import { getSubmissionTestcaseDetail } from '@/lib/api/submissions';
import type { SubmissionEvaluationModel, SubmissionTestcaseDetailModel } from '@/lib/api/contracts';

type ResultRow = SubmissionResultsModel['results'][number];
type StatusLabels = Dictionary['submissions']['record']['status'];

export interface SubmissionResultsTabProps {
  readonly model: SubmissionResultsModel;
  readonly evaluations?: SubmissionEvaluationModel['evaluations'];
}

function TimeMeter({ seconds }: { seconds: number | null }): React.JSX.Element {
  const pct = seconds === null ? 0 : Math.min(100, (seconds / 2) * 100);
  return (
    <span className="inline-flex items-center gap-2">
      <span className="h-2 w-24 border border-border bg-muted" aria-hidden="true">
        <span className="block h-full bg-primary" style={{ width: `${pct}%` }} />
      </span>
      <span className="font-mono text-xs">{seconds === null ? '—' : `${seconds.toFixed(3)} s`}</span>
    </span>
  );
}

function outcomeGlyph(outcome: string | null): React.JSX.Element {
  if (outcome === 'ok') return <CheckCircle2 className="text-success w-5 h-5 shrink-0" />;
  if (outcome === 'fail') return <XCircle className="text-destructive w-5 h-5 shrink-0" />;
  if (outcome === null) return <Loader2 className="text-info w-5 h-5 animate-spin shrink-0" />;
  return <AlertCircle className="text-muted-foreground w-5 h-5 shrink-0" />;
}

// Why the same wording as the row: the status line is derived from the outcome
// columns, so a reader sees one interpretation per dataset rather than a second
// interpretation in a summary card.
function phaseLabel(phase: SubmissionJudgingPhase, labels: StatusLabels): string {
  return labels[judgingPhaseLabelKey(phase)];
}

function scoreTone(result: ResultRow): string {
  return (result.score ?? 0) > 0
    ? 'text-success border-success/30 bg-success/10'
    : 'text-destructive border-destructive/30 bg-destructive/10';
}

function ResultCard({ result }: { readonly result: ResultRow }): React.JSX.Element {
  // Why: a scoring run is an event of the evaluation service rather than of a contest, so it reads
  // in the reviewer's own zone.
  const formatTimestamp = useFormatTimestamp();
  const record = useDictionary().submissions.record;
  const compilationFailed = result.compilationOutcome === 'fail';
  return (
    <div className="bg-muted/40 rounded-xl p-4 border border-border space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
          {interpolate(record.results.dataset, { id: result.datasetId })}
        </h3>
        {result.score !== null && (
          <span className={cn('text-sm px-2 py-0.5 rounded-full border shrink-0', scoreTone(result))}>
            {interpolate(record.status.points, { score: result.score.toFixed(1) })}
          </span>
        )}
      </div>
      <div className="flex items-center gap-2">
        {outcomeGlyph(result.compilationOutcome)}
        <span className="font-medium capitalize">{result.compilationOutcome ?? record.results.pending}</span>
      </div>
      <div className="flex items-center gap-2">
        {outcomeGlyph(result.evaluationOutcome)}
        <span className="font-medium capitalize">
          {compilationFailed ? record.results.compilationSkipped : result.evaluationOutcome ?? record.results.evaluationSkipped}
        </span>
      </div>
      <div className="flex flex-wrap gap-4 text-xs text-muted-foreground font-mono">
        {result.compilationTime !== null && (
          <span>{record.results.stats.time + ': ' + result.compilationTime.toFixed(3) + 's'}</span>
        )}
        {result.compilationMemoryBytes !== null && (
          <span>{record.results.stats.memory + ': ' + (result.compilationMemoryBytes / 1024 / 1024).toFixed(2) + ' MB'}</span>
        )}
        {result.publicScore !== null && (
          <span>{record.results.stats.public + ': ' + result.publicScore.toFixed(1)}</span>
        )}
        {result.scoredAt !== null && (
          <span>{record.results.stats.scored + ': ' + formatTimestamp(result.scoredAt)}</span>
        )}
      </div>
    </div>
  );
}

function ResultsFiles({ files }: { readonly files: SubmissionResultsModel['files'] }): React.JSX.Element {
  const source = useDictionary().submissions.record.source;
  return (
    <Card className="space-y-2">
      <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{source.title}</h3>
      {files.map((file) => (
        <div key={file.id} className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-mono">{file.filename}</span>
          {file.digest !== '' && <SubmissionFileActions file={{ filename: file.filename, digest: file.digest }} />}
        </div>
      ))}
    </Card>
  );
}

export function SubmissionResultsTab({ model, evaluations = [] }: SubmissionResultsTabProps): React.JSX.Element {
  const record = useDictionary().submissions.record;
  const copy = record.results.testcaseTable;
  const [openRow, setOpenRow] = useState<SubmissionEvaluationModel['evaluations'][number] | null>(null);
  const [detail, setDetail] = useState<SubmissionTestcaseDetailModel | null>(null);
  const invoker = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (openRow === null) return;
    let live = true;
    void getSubmissionTestcaseDetail(model.submissionId, openRow.testcaseId).then((value) => { if (live) setDetail(value); });
    return () => { live = false; };
  }, [openRow, model.submissionId]);
  useEffect(() => {
    if (openRow === null) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setOpenRow(null);
        setDetail(null);
        invoker.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openRow]);
  return (
    <div className="space-y-6">
      {model.results.length === 0 ? (
        <EmptyState icon={FileCode} title={record.results.emptyTitle} description={record.results.emptyDescription} />
      ) : (
        <>
          <table className="w-full border-collapse text-sm">
            <caption className="sr-only">{copy.caption}</caption>
            <thead>
              <tr className="border-b border-border bg-muted text-left text-xs text-muted-foreground">
                <th scope="col" className="px-2 py-1 font-semibold">{copy.testcase}</th>
                <th scope="col" className="px-2 py-1 font-semibold">{copy.verdict}</th>
                <th scope="col" className="px-2 py-1 font-semibold">{copy.time}</th>
              </tr>
            </thead>
            <tbody>
              {evaluations.map((row) => (
                <tr key={row.id} className="border-b border-border hover:bg-muted">
                  <td className="px-2 py-1">
                    <button
                      ref={openRow?.id === row.id ? invoker : undefined}
                      type="button"
                      className="text-left font-mono text-xs underline-offset-2 hover:underline"
                      onClick={() => { setOpenRow(row); setDetail(null); }}
                    >
                      {row.testcaseName ?? `#${row.testcaseId}`}
                    </button>
                  </td>
                  <td className="px-2 py-1 text-xs">{row.outcome ?? '—'}</td>
                  <td className="px-2 py-1"><TimeMeter seconds={row.executionTime} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {openRow !== null && (
            <div className="fixed inset-0 z-40 flex items-center justify-center bg-foreground/40 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) { setOpenRow(null); invoker.current?.focus(); } }}>
              <div role="dialog" aria-modal="true" aria-label={copy.caption} className="max-h-[90vh] w-full max-w-[1024px] overflow-auto border border-border bg-card p-4 shadow-[var(--shadow-hard)]">
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-base font-semibold">{openRow.testcaseName ?? `#${openRow.testcaseId}`}</h3>
                  <button type="button" className="text-xs font-semibold" onClick={() => { setOpenRow(null); setDetail(null); invoker.current?.focus(); }}>{copy.close}</button>
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  <section>
                    <h4 className="text-xs font-semibold text-muted-foreground">{copy.source}</h4>
                    <ul className="mt-1 font-mono text-xs">{model.files.map((file) => <li key={file.id}>{file.filename}</li>)}</ul>
                  </section>
                  <section className="space-y-2 text-xs">
                    <div><h4 className="font-semibold text-muted-foreground">{copy.input}</h4><pre className="whitespace-pre-wrap font-mono">{detail?.testcaseReadable ? detail.input : '—'}</pre></div>
                    <div><h4 className="font-semibold text-muted-foreground">{copy.expected}</h4><pre className="whitespace-pre-wrap font-mono">{detail?.testcaseReadable ? detail.expectedOutput : '—'}</pre></div>
                    <div><h4 className="font-semibold text-muted-foreground">{copy.actual}</h4><pre className="whitespace-pre-wrap font-mono">{detail?.output ?? '—'}</pre></div>
                  </section>
                </div>
              </div>
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {model.results.map((result) => (
              <ResultCard key={result.datasetId} result={result} />
            ))}
          </div>
          <Card className="space-y-1">
            {model.results.map((result) => (
              <div key={result.datasetId} className="text-sm text-muted-foreground">
                {interpolate(record.results.dataset, { id: result.datasetId }) + ': ' + phaseLabel(judgingPhaseOf(result), record.status)}
              </div>
            ))}
          </Card>
        </>
      )}
      {model.files.length > 0 && <ResultsFiles files={model.files} />}
    </div>
  );
}
