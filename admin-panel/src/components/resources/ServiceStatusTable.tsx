'use client';

import { useMemo, useState } from 'react';
import type { ServiceStatus, ServiceStatusRow } from '@/lib/api/contracts';
import type { Dictionary } from '@/lib/dictionary';
import { interpolate } from '@/lib/interpolate';
import { cn } from '@/lib/utils';

type Copy = Dictionary['dashboard']['serviceStatus'];
type RowState = 'ok' | 'degraded' | 'down' | 'unknown';

const STATE_TONE: Record<Exclude<RowState, 'ok'>, string> = {
  degraded: 'bg-warning-surface text-warning-surface-foreground',
  down: 'bg-destructive-surface text-destructive-surface-foreground',
  unknown: 'bg-muted',
};

function sortedRows(data: ServiceStatus): ServiceStatusRow[] {
  return [...(data.services ?? [])].sort((left, right) => Number(left.status !== 'ok') - Number(right.status !== 'ok'));
}

function summaryCopy(data: ServiceStatus, copy: Copy): string {
  const faults = (data.services ?? []).filter((service) => service.status !== 'ok');
  if (faults.length === 0) return interpolate(copy.summary, { total: (data.services ?? []).length });
  const state = faults[0]?.status;
  if (state === 'degraded') return copy.oneDegraded;
  if (state === 'down') return copy.oneDown;
  return copy.oneUnknown;
}

function stateWord(state: RowState, copy: Copy): string {
  if (state === 'degraded') return copy.degraded;
  if (state === 'down') return copy.down;
  if (state === 'unknown') return copy.unknown;
  return copy.running;
}

function stateClass(state: RowState, copy: Copy): string {
  return state === 'ok' ? 'inline-flex items-center justify-end gap-2' : cn('inline-flex items-center justify-end gap-2');
}

function LatencyBar({ row }: { row: ServiceStatusRow }): React.JSX.Element {
  const value = row.latencyMs ?? 0;
  const under = Math.min(100, value, 50);
  const over = Math.max(0, Math.min(100, value) - 50);
  const peak = row.peakMs ?? value;
  return (
    <span className="relative block h-2.5 w-full border border-border bg-muted" aria-hidden="true">
      <span className="absolute inset-y-0 left-0 bg-muted-foreground" style={{ width: `${under}%` }} />
      {over > 0 && <span className="absolute inset-y-0 bg-foreground" style={{ left: '50%', width: `${over}%` }} />}
      <span className="absolute -top-1 -bottom-1 left-1/2 w-px bg-foreground" />
      <span className="absolute -top-1 bottom-[-4px] w-0.5 bg-foreground" style={{ left: `calc(${Math.min(100, peak)}% - 1px)` }} />
    </span>
  );
}

export function ServiceStatusTable({ data, copy }: { data: ServiceStatus; copy: Copy }): React.JSX.Element {
  const [openId, setOpenId] = useState<string | null>(null);
  const rows = useMemo(() => sortedRows(data), [data]);
  return (
    <section className="border border-border bg-card shadow-[var(--shadow-hard)]" aria-label={copy.title}>
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-3 py-2">
        <h2 className="text-base font-semibold">{copy.title}</h2>
        <span className="text-xs font-semibold">{summaryCopy(data, copy)}</span>
      </header>
      <div className="p-3">
        <div className="hidden grid-cols-[minmax(160px,1.2fr)_minmax(130px,165px)_88px_minmax(120px,1fr)] gap-x-3 border-b border-border bg-muted px-2 py-1 text-xs font-semibold text-muted-foreground md:grid">
          <span>{copy.title}</span>
          <span>{copy.latency}</span>
          <span className="text-right">{copy.time}</span>
          <span>{copy.state}</span>
        </div>
        <div>
          {rows.map((row) => (
            <div key={row.id} className="border-b border-border last:border-b-0">
              <button
                type="button"
                aria-expanded={openId === row.id}
                onClick={() => setOpenId((current) => (current === row.id ? null : row.id))}
                className={cn(
                  'grid w-full grid-cols-[minmax(160px,1.2fr)_minmax(130px,165px)_88px_minmax(120px,1fr)] items-center gap-x-3 px-2 py-2 text-left transition-colors duration-200 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  row.status !== 'ok' && STATE_TONE[row.status],
                )}
              >
                <span className="flex min-w-0 flex-col">
                  <span className="text-base font-semibold leading-normal">{row.name}</span>
                  <span className="font-mono text-xs text-muted-foreground">{row.id}</span>
                </span>
                <LatencyBar row={row} />
                <span className="text-right font-mono text-xs">{row.latencyMs === null ? '—' : `${row.latencyMs} ms`}</span>
                <span className={stateClass(row.status, copy)}>
                  {row.status === 'ok' ? (
                    <span className="sr-only">{copy.running}</span>
                  ) : (
                    <span className="text-xs font-semibold">{stateWord(row.status, copy)}</span>
                  )}
                </span>
              </button>
              {openId === row.id && (
                <div className="grid gap-2 border-t border-border bg-muted px-3 py-2 text-xs md:grid-cols-4">
                  <span><span className="font-semibold text-muted-foreground">{copy.check}: </span><span className="font-mono">{row.check}</span></span>
                  <span><span className="font-semibold text-muted-foreground">{copy.error}: </span><span className="font-mono">{row.error ?? '—'}</span></span>
                  <span><span className="font-semibold text-muted-foreground">{copy.p50p95}: </span><span className="font-mono">{row.p50Ms ?? '—'} / {row.p95Ms ?? '—'} ms</span></span>
                  <span><span className="font-semibold text-muted-foreground">{copy.updated}: </span><span className="font-mono">{row.updatedAt}</span></span>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function ServiceOutageCard({ data, copy }: { data: ServiceStatus; copy: Copy }): React.JSX.Element {
  const [checking, setChecking] = useState(false);
  const [copied, setCopied] = useState(false);
  const rows = sortedRows(data).slice(0, 4);
  return (
    <section className="mx-auto w-full max-w-[560px] border border-border bg-card shadow-[var(--shadow-hard)]" aria-label={copy.outageTitle}>
      <header className="border-b border-border px-3 py-3">
        <h2 className="inline-block border-b-[3px] border-double border-border pb-1 text-2xl font-semibold">{copy.outageTitle}</h2>
      </header>
      <div className="px-3">
        {rows.map((row) => (
          <div key={row.id} className={cn('grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-border px-2 py-2 text-xs last:border-b-0', row.status !== 'ok' && STATE_TONE[row.status])}>
            <span className="text-base font-semibold">{row.name}</span>
            {row.status === 'ok' ? <span className="sr-only">{copy.running}</span> : <span className="text-xs font-semibold">{stateWord(row.status, copy)}</span>}
          </div>
        ))}
      </div>
      <footer className="grid grid-cols-[auto_1px_auto] items-center gap-3 border-t border-border bg-secondary px-3 py-1">
        <button
          type="button"
          className="min-h-8 border border-border bg-primary px-3 text-xs font-semibold text-primary-foreground shadow-[var(--shadow-hard)] transition-colors duration-200 hover:bg-background hover:text-primary"
          onClick={() => setChecking(true)}
        >
          {checking ? copy.checking : copy.tryAgain}
        </button>
        <span className="my-1 self-stretch border-l border-dashed border-border" aria-hidden="true" />
        <button
          type="button"
          className="font-mono text-xs text-muted-foreground hover:text-primary"
          title={copy.copyReference}
          onClick={() => setCopied(true)}
        >
          {copied ? copy.copied : copy.reference}
        </button>
      </footer>
    </section>
  );
}
