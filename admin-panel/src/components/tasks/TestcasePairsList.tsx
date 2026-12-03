'use client';

import { AlertCircle, Check, Eye } from 'lucide-react';
import { InlineAlert } from '@/components/core/InlineAlert';
import { StatusPill } from '@/components/core/StatusPill';
import { getEncodingLabel } from '@/lib/file-encoding';
import type { FilePair } from './testcase-helpers';

interface PairsListProps {
  pairs: FilePair[];
  onPreview: (pairId: string) => void;
}

/** Truthy when the pair is complete, which is the only state this row renders. */
function isReady(pair: FilePair): boolean {
  return pair.status === 'ready';
}

export function TestcasePairsList({ pairs, onPreview }: PairsListProps): React.JSX.Element | null {
  if (pairs.length === 0) return null;
  return (
    <div className="space-y-2">
      <div className="sticky top-0 z-10 flex items-center justify-between bg-card px-2 py-2 text-xs font-bold uppercase text-muted-foreground">
        <span>Matched Pairs ({pairs.length})</span>
        <span>Status</span>
      </div>
      {pairs.map((pair) => (
        <div
          key={pair.id}
          className="flex items-center justify-between gap-4 rounded-none border border-border bg-muted/30 p-3"
        >
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-none bg-secondary text-xs font-bold text-secondary-foreground">
              {pair.id}
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="truncate text-xs text-muted-foreground">
                  In: <span className="text-foreground">{pair.inputFile?.name ?? 'Missing'}</span>
                </span>
                {pair.subtask && (
                  <span className="rounded-none border border-border bg-secondary px-1.5 py-px text-xs text-secondary-foreground">
                    {pair.subtask}
                  </span>
                )}
              </div>
              <span className="truncate text-xs text-muted-foreground">
                Out: <span className="text-foreground">{pair.outputFile?.name ?? 'Missing'}</span>
              </span>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                {pair.inputFile && (
                  <span>
                    Input: <span className="text-foreground">{getEncodingLabel(pair.inputFile.selectedEncoding)}</span>
                    <span className="text-muted-foreground"> (detected {getEncodingLabel(pair.inputFile.detectedEncoding)})</span>
                  </span>
                )}
                {pair.outputFile && (
                  <span>
                    Output: <span className="text-foreground">{getEncodingLabel(pair.outputFile.selectedEncoding)}</span>
                    <span className="text-muted-foreground"> (detected {getEncodingLabel(pair.outputFile.detectedEncoding)})</span>
                  </span>
                )}
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              onClick={() => onPreview(pair.id)}
              className="flex min-h-11 items-center gap-1.5 rounded-none border border-border bg-card px-3 py-1.5 text-xs text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              <Eye className="h-3.5 w-3.5" aria-hidden />
              Preview
            </button>
            {/* One state, stated once: the pair is ready or it is missing a file, and the row
                already names which file is missing in its own text. */}
            {isReady(pair) ? (
              <StatusPill status="ready" />
            ) : (
              <InlineAlert tone="destructive" title="Incomplete">
                This pair is missing a file.
              </InlineAlert>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
