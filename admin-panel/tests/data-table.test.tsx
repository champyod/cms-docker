// @vitest-environment happy-dom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DataTable, type DataTableColumn } from '@/components/core/DataTable';
import { EMPTY_TABLE_QUERY, type TableQuery } from '@/lib/table/tableQuery';

afterEach(cleanup);

interface Person {
  name: string;
  age: number;
}

const PEOPLE: Person[] = [
  { name: 'Grace', age: 45 },
  { name: 'Ada', age: 36 },
  { name: 'Linus', age: 30 },
];

const COLUMNS: DataTableColumn<Person>[] = [
  { accessorKey: 'name', header: 'Name' },
  { accessorKey: 'age', header: 'Age' },
];

function bodyRows(): string[] {
  return screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent ?? '').join('|'));
}

interface HarnessProps {
  readonly initialQuery?: Partial<TableQuery>;
  readonly data?: Person[];
  readonly manual?: boolean;
  readonly rowCount?: number;
  readonly loading?: boolean;
  readonly emptyMessage?: string;
  readonly onQueryChange?: (query: TableQuery) => void;
}

function Harness({ initialQuery, data = PEOPLE, manual = false, rowCount, loading = false, emptyMessage, onQueryChange }: HarnessProps) {
  const [query, setQuery] = useState<TableQuery>({ ...EMPTY_TABLE_QUERY, ...initialQuery });
  return (
    <DataTable
      ariaLabel="People"
      columns={COLUMNS}
      data={data}
      query={query}
      manual={manual}
      rowCount={rowCount}
      loading={loading}
      emptyMessage={emptyMessage}
      onQueryChange={(next) => {
        onQueryChange?.(next);
        setQuery(next);
      }}
    />
  );
}

describe('the DataTable over TanStack Table v9', () => {
  it('sorts the rows from the URL sort and toggles through the header under the React Compiler', () => {
    render(<Harness initialQuery={{ sort: 'age', order: 'desc' }} />);

    expect(bodyRows()).toEqual(['Grace|45', 'Ada|36', 'Linus|30']);
    const ageHeader = screen.getByRole('columnheader', { name: /Age/ });
    expect(ageHeader.getAttribute('aria-sort')).toBe('descending');

    fireEvent.click(screen.getByRole('button', { name: /Name/ }));
    expect(screen.getByRole('columnheader', { name: /Name/ }).getAttribute('aria-sort')).toBe('ascending');
    expect(bodyRows()).toEqual(['Ada|36', 'Grace|45', 'Linus|30']);

    fireEvent.click(screen.getByRole('button', { name: /Name/ }));
    expect(screen.getByRole('columnheader', { name: /Name/ }).getAttribute('aria-sort')).toBe('descending');
    expect(bodyRows()).toEqual(['Linus|30', 'Grace|45', 'Ada|36']);
  });

  it('pages the loaded rows and reports the next page through the query callback', () => {
    const onQueryChange = vi.fn();
    render(<Harness initialQuery={{ perPage: 2 }} onQueryChange={onQueryChange} />);

    expect(bodyRows()).toHaveLength(2);
    expect(screen.getByText('Page 1 of 2')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    expect(onQueryChange).toHaveBeenCalledWith(expect.objectContaining({ page: 2, perPage: 2 }));
    expect(screen.getByText('Page 2 of 2')).toBeTruthy();
    expect(bodyRows()).toEqual(['Linus|30']);
    expect((screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('filters the loaded rows from the URL search', () => {
    render(<Harness initialQuery={{ search: 'gra' }} />);
    expect(bodyRows()).toEqual(['Grace|45']);
  });

  it('renders the server page as given in manual mode and takes the page count from rowCount', () => {
    const onQueryChange = vi.fn();
    render(
      <Harness
        manual
        data={[{ name: 'Ada', age: 36 }]}
        rowCount={40}
        initialQuery={{ page: 2, perPage: 20 }}
        onQueryChange={onQueryChange}
      />,
    );

    expect(bodyRows()).toEqual(['Ada|36']);
    expect(screen.getByText('40 rows')).toBeTruthy();
    expect(screen.getByText('Page 2 of 2')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    expect(onQueryChange).toHaveBeenCalledWith(expect.objectContaining({ page: 1, perPage: 20 }));
  });

  it('names the empty and loading states and exposes the row count', () => {
    const { rerender } = render(<Harness data={[]} emptyMessage="No people yet" />);
    expect(screen.getByText('No people yet')).toBeTruthy();
    expect(screen.getByRole('table', { name: 'People' })).toBeTruthy();

    rerender(<Harness data={[]} loading />);
    expect(screen.getByText('Loading...')).toBeTruthy();
    expect(screen.getByRole('table', { name: 'People' }).getAttribute('aria-busy')).toBe('true');
  });
});
