// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

import { fillPlaceholders } from '@/lib/fill-placeholders';
import { ListPage } from '@/components/patterns/ListPage';
import { BoardPage } from '@/components/patterns/BoardPage';
import { StatGrid } from '@/components/patterns/StatGrid';

afterEach(cleanup);

describe('fillPlaceholders', () => {
  it('fills every named placeholder', () => {
    expect(fillPlaceholders('{shown} of {total} tasks', { shown: 5, total: 41 })).toBe('5 of 41 tasks');
  });

  it('fills a repeated placeholder everywhere it appears', () => {
    expect(fillPlaceholders('{count} + {count}', { count: 2 })).toBe('2 + 2');
  });

  it('leaves an unknown placeholder for the translator to see', () => {
    expect(fillPlaceholders('{shown} of {total}', { shown: 1 })).toBe('1 of {total}');
  });

  it('does not read a value as a pattern', () => {
    expect(fillPlaceholders('{a} and {b}', { a: '$&', b: '$1' })).toBe('$& and $1');
  });
});

describe('ListPage', () => {
  const base = {
    breadcrumbs: [],
    title: 'Tasks',
    emptyState: <p>nothing here</p>,
  };

  it('renders the records when the list is not empty', () => {
    render(
      <ListPage {...base} isEmpty={false}>
        <p>four rows</p>
      </ListPage>,
    );
    expect(screen.getByText('four rows')).toBeTruthy();
    expect(screen.queryByText('nothing here')).toBeNull();
  });

  it('renders the empty state instead of the records', () => {
    render(
      <ListPage {...base} isEmpty>
        <p>four rows</p>
      </ListPage>,
    );
    expect(screen.getByText('nothing here')).toBeTruthy();
    expect(screen.queryByText('four rows')).toBeNull();
  });

  it('announces the count so a filtered view cannot pass for the whole set', () => {
    render(
      <ListPage {...base} count="5 of 41 tasks">
        <p>rows</p>
      </ListPage>,
    );
    expect(screen.getByRole('status').textContent).toBe('5 of 41 tasks');
  });
});

describe('StatGrid', () => {
  it('renders one entry per total and groups the number in the reader language', () => {
    render(
      <StatGrid
        locale="en-US"
        totals={[{ id: 'users', label: 'Total users', value: 1284 }]}
      />,
    );
    expect(screen.getByText('Total users')).toBeTruthy();
    expect(screen.getByText('1,284')).toBeTruthy();
  });

  it('pairs each label with its value in a definition list', () => {
    const { container } = render(
      <StatGrid totals={[{ id: 'p', label: 'Pending', value: 3 }]} />,
    );
    expect(container.querySelectorAll('dt')).toHaveLength(1);
    expect(container.querySelectorAll('dd')).toHaveLength(1);
  });
});

describe('BoardPage', () => {
  it('gives each section its own empty, so one empty section is not an empty page', () => {
    render(
      <BoardPage
        breadcrumbs={[]}
        sections={[
          { id: 'a', title: 'Admins', kind: 'admins', empty: 'no admins', rows: <p>ada</p> },
          { id: 'b', title: 'Groups', kind: 'groups', empty: 'no groups', rows: <p>core</p> },
        ]}
      />,
    );
    expect(screen.getByText('ada')).toBeTruthy();
    expect(screen.getByText('no groups')).toBeTruthy();
    expect(screen.getByText('no admins')).toBeTruthy();
  });

  it('labels each section by its own title', () => {
    render(
      <BoardPage
        breadcrumbs={[]}
        sections={[{ id: 'a', title: 'Admins', kind: 'admins', empty: 'none', rows: <p>ada</p> }]}
      />,
    );
    expect(screen.getByRole('region', { name: 'Admins' })).toBeTruthy();
  });
});
