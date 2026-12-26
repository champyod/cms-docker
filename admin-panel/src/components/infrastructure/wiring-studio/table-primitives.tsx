'use client';

import { Button } from '@/components/core/Button';
import { EmptyState } from '@/components/core/EmptyState';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/core/Table';

export interface RowAction {
  readonly label: string;
  readonly onClick: () => void;
  readonly disabled?: boolean;
}

export interface TableRowData {
  readonly key: string;
  readonly cells: readonly string[];
  readonly actions: readonly RowAction[];
}

export function StudioTable({
  headers,
  rows,
  empty,
}: {
  readonly headers: readonly string[];
  readonly rows: readonly TableRowData[];
  readonly empty: string;
}): React.JSX.Element {
  if (rows.length === 0) return <EmptyState title={empty} />;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {headers.map((header) => <TableHead key={header}>{header}</TableHead>)}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.key}>
            {row.cells.map((cell, index) => <TableCell key={`${row.key}:${index}`}>{cell}</TableCell>)}
            <TableCell>
              <div className="flex flex-wrap gap-1">
                {row.actions.map((action) => (
                  <Button
                    key={action.label}
                    size="sm"
                    variant="secondary"
                    disabled={action.disabled === true}
                    onClick={action.onClick}
                  >
                    {action.label}
                  </Button>
                ))}
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
