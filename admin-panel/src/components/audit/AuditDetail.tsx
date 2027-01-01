'use client';

import { useState } from 'react';
import { Copy, Check } from 'lucide-react';
import type { AuditDetailRow } from '@/lib/api/contracts';
import type { AuditDict } from './auditTypes';

interface AuditDetailContentProps {
  detail: AuditDetailRow;
  dict: AuditDict;
  copiedField: string | null;
  onCopy: (text: string, field: string) => void;
}

interface AuditJsonValueProps {
  value: unknown;
  label: string;
  copiedField: string | null;
  onCopy: (text: string, field: string) => void;
}

export function AuditJsonValue({ value, label, copiedField, onCopy }: AuditJsonValueProps): React.JSX.Element {
  const formatted = value ? JSON.stringify(value, null, 2) : 'null';
  return (
    <div className="relative group">
      <pre className="bg-muted/60 rounded-lg p-4 text-xs font-mono overflow-auto max-h-80 whitespace-pre-wrap break-all text-foreground border border-border">
        {formatted}
      </pre>
      <button
        type="button"
        onClick={() => onCopy(formatted, label)}
        className="absolute top-2 right-2 p-1 rounded bg-muted text-muted-foreground hover:text-foreground transition-colors"
        aria-label={`Copy ${label}`}
      >
        {copiedField === label ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
      </button>
    </div>
  );
}

export function AuditDetailContent({ detail, dict, copiedField, onCopy }: AuditDetailContentProps): React.JSX.Element {
  const [showRaw, setShowRaw] = useState(false);
  const before = (detail.before_values ?? {}) as Record<string, unknown>;
  const after = (detail.after_values ?? {}) as Record<string, unknown>;
  const keys = Array.from(new Set([...Object.keys(before), ...Object.keys(after)])).sort();
  const format = (value: unknown): string =>
    value === undefined ? '—' : typeof value === 'string' ? value : JSON.stringify(value);
  return (
    <>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
        <div>
          <span className="text-muted-foreground">{dict.ip}: </span>
          <span className="font-mono text-foreground">{detail.ip ?? '—'}</span>
        </div>
        <div>
          <span className="text-muted-foreground">{dict.sessionId}: </span>
          <span className="font-mono text-foreground">{detail.session_id ?? '—'}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-muted-foreground">{dict.entryHash}: </span>
          <span className="font-mono text-xs text-foreground truncate max-w-[240px]">
            {detail.entry_hash ?? '—'}
          </span>
          {detail.entry_hash && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onCopy(detail.entry_hash ?? '', 'hash');
              }}
              className="p-1 rounded text-muted-foreground hover:text-foreground transition-colors"
              aria-label="Copy entry hash"
            >
              <Copy className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {detail.reason && (
        <div className="text-sm">
          <span className="text-muted-foreground">{dict.columns.reason}: </span>
          <span className="text-foreground">{detail.reason}</span>
        </div>
      )}

      <table className="w-full text-sm border-collapse">
        <caption className="sr-only">{dict.expandedDetails}</caption>
        <thead>
          <tr className="border-b border-border text-left text-xs text-muted-foreground">
            <th scope="col" className="py-2 pr-3 font-semibold">{dict.diffField}</th>
            <th scope="col" className="py-2 pr-3 font-semibold">{dict.beforeValues}</th>
            <th scope="col" className="py-2 pr-3 font-semibold">{dict.afterValues}</th>
            <th scope="col" className="py-2 font-semibold">{dict.diffChanged}</th>
          </tr>
        </thead>
        <tbody>
          {keys.map((key) => {
            const changed = JSON.stringify(before[key]) !== JSON.stringify(after[key]);
            return (
              <tr key={key} className={`border-b border-border ${changed ? '' : 'text-muted-foreground'}`}>
                <td className="py-2 pr-3 font-mono text-xs">{key}</td>
                <td className="py-2 pr-3 font-mono text-xs whitespace-pre-wrap break-all">
                  {changed ? `- ${format(before[key])}` : format(before[key])}
                </td>
                <td className="py-2 pr-3 font-mono text-xs whitespace-pre-wrap break-all">
                  {changed ? `+ ${format(after[key])}` : format(after[key])}
                </td>
                <td className="py-2 text-xs">{changed ? dict.diffChanged : dict.diffSame}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <details className="mt-4" open={showRaw}>
        <summary
          className="cursor-pointer text-xs font-semibold text-muted-foreground"
          onClick={(event) => {
            event.preventDefault();
            setShowRaw((value) => !value);
          }}
        >
          {dict.rawJson}
        </summary>
        <div className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <h4 className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-2">
              {dict.beforeValues}
            </h4>
            <AuditJsonValue value={detail.before_values} label="before" copiedField={copiedField} onCopy={onCopy} />
          </div>
          <div>
            <h4 className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-2">
              {dict.afterValues}
            </h4>
            <AuditJsonValue value={detail.after_values} label="after" copiedField={copiedField} onCopy={onCopy} />
          </div>
        </div>
      </details>
    </>
  );
}
