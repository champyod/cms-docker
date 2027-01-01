'use client';

import { useContext, useMemo, useState } from 'react';
import { Globe, Lock } from 'lucide-react';
import { DictionaryContext } from '@/hooks/useDictionary';
import type { Dictionary } from '@/lib/dictionary';
import { Button } from '@/components/core/Button';
import en from '@/dictionaries/en.json';

export interface TestcaseRow {
  readonly id: number;
  readonly codename: string;
  readonly public: boolean;
  readonly subtask?: string | null;
}

interface DatasetTestcaseTableProps {
  readonly testcases: readonly TestcaseRow[];
  readonly onTogglePublic: (id: number) => void;
  readonly onDeleteTestcase: (id: number) => void;
}

const PAGE_SIZE = 50;

function copyOf(dictionary: Dictionary | null | undefined): Dictionary['tasks']['testcaseTable'] {
  return (dictionary ?? (en as unknown as Dictionary)).tasks.testcaseTable;
}

function SubtaskBars({ rows, copy }: { rows: readonly TestcaseRow[]; copy: Dictionary['tasks']['testcaseTable'] }): React.JSX.Element | null {
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (row.subtask == null || row.subtask === '') continue;
    counts.set(row.subtask, (counts.get(row.subtask) ?? 0) + 1);
  }
  const total = [...counts.values()].reduce((sum, value) => sum + value, 0);
  if (total === 0) return null;
  const parts = [...counts.entries()].map(([name, count]) => ({ name, count, share: count / total }));
  const stacked = parts.length <= 4 && parts.every((part) => part.share >= 0.08);
  return (
    <div className="mb-3 space-y-2">
      <span className="text-xs font-semibold text-muted-foreground">{copy.subtaskPoints}</span>
      {stacked ? (
        <div className="flex h-3 w-full overflow-hidden border border-border" role="img" aria-label={copy.subtaskPoints}>
          {parts.map((part) => (
            <span key={part.name} className="block h-full bg-primary" style={{ width: `${part.share * 100}%` }}>
              <span className="sr-only">{part.name} {Math.round(part.share * 100)}%</span>
            </span>
          ))}
        </div>
      ) : (
        <div className="space-y-1">
          {parts.slice(0, 8).map((part) => (
            <div key={part.name} className="flex items-center gap-2 text-xs">
              <span className="w-16 truncate">{part.name}</span>
              <span className="h-2 bg-primary" style={{ width: `${part.share * 100}%` }} />
              <span className="font-mono">{Math.round(part.share * 100)}%</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function DatasetTestcaseTable({ testcases, onTogglePublic, onDeleteTestcase }: DatasetTestcaseTableProps): React.JSX.Element {
  const dictionary = useContext(DictionaryContext);
  const copy = copyOf(dictionary);
  const [page, setPage] = useState(1);
  const [subtask, setSubtask] = useState<string | null>(null);
  const subtasks = useMemo(
    () => Array.from(new Set(testcases.map((row) => row.subtask).filter((value): value is string => value != null && value !== ''))),
    [testcases],
  );
  const filtered = useMemo(
    () => (subtask === null ? testcases : testcases.filter((row) => row.subtask === subtask)),
    [testcases, subtask],
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, totalPages);
  const rows = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const from = filtered.length === 0 ? 0 : (current - 1) * PAGE_SIZE + 1;
  const to = Math.min(filtered.length, current * PAGE_SIZE);

  return (
    <div>
      {subtasks.length > 4 && (
        <div className="mb-2 flex flex-wrap gap-1">
          <button type="button" className={`px-2 py-1 text-xs ${subtask === null ? 'bg-primary text-primary-foreground' : 'bg-muted'}`} onClick={() => { setSubtask(null); setPage(1); }}>{copy.allSubtasks}</button>
          {subtasks.map((name) => (
            <button key={name} type="button" className={`px-2 py-1 text-xs ${subtask === name ? 'bg-primary text-primary-foreground' : 'bg-muted'}`} onClick={() => { setSubtask(name); setPage(1); }}>{name}</button>
          ))}
        </div>
      )}
      <SubtaskBars rows={testcases} copy={copy} />
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">{copy.caption}</caption>
        <thead>
          <tr className="border-b border-border bg-muted text-left text-xs text-muted-foreground">
            <th scope="col" className="px-2 py-1 font-semibold">{copy.name}</th>
            <th scope="col" className="px-2 py-1 font-semibold">{copy.public}</th>
            <th scope="col" className="px-2 py-1 font-semibold">{copy.actions}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-b border-border">
              <td className="px-2 py-1 font-mono text-xs">{row.codename}</td>
              <td className="px-2 py-1">{row.public ? copy.publicYes : copy.publicNo}</td>
              <td className="px-2 py-1">
                <Button
                  variant="ghost"
                  size="sm"
                  iconOnly
                  icon={row.public ? Globe : Lock}
                  tooltip={row.public ? 'Make testcase private' : 'Make testcase public'}
                  aria-label={row.public ? 'Make testcase private' : 'Make testcase public'}
                  className={`size-11 ${row.public ? 'text-success' : 'text-muted-foreground'}`}
                  onClick={() => onTogglePublic(row.id)}
                />
                <Button variant="ghost" size="sm" onClick={() => onDeleteTestcase(row.id)}>{copy.delete}</Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>{copy.range.replace('{from}', String(from)).replace('{to}', String(to)).replace('{total}', String(filtered.length))}</span>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" disabled={current <= 1} onClick={() => setPage(current - 1)}>{copy.previous}</Button>
          <Button variant="secondary" size="sm" disabled={current >= totalPages} onClick={() => setPage(current + 1)}>{copy.next}</Button>
        </div>
      </div>
    </div>
  );
}
