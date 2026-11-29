// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

import { fillPlaceholders } from '@/lib/fill-placeholders';
import { ListPage } from '@/components/patterns/ListPage';
import { BoardPage } from '@/components/patterns/BoardPage';
import { DetailPage } from '@/components/patterns/DetailPage';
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

  it('puts the query and the count on a page band above the block (topic 16)', () => {
    const { container } = render(
      <ListPage {...base} controls={<input aria-label="Search" />} count="5 of 41 tasks">
        <p>rows</p>
      </ListPage>,
    );
    const band = container.querySelector('[data-band="page"]');
    expect(band).toBeTruthy();
    expect(band?.textContent).toContain('5 of 41 tasks');
    expect(band?.querySelector('input[aria-label="Search"]')).toBeTruthy();
    // The block follows the band, never the other way around.
    expect(band!.compareDocumentPosition(container.querySelector('p:not([role])')!)).toBeTruthy();
  });

  it('draws no band when the page has neither a query nor a count', () => {
    const { container } = render(
      <ListPage {...base} isEmpty={false}>
        <p>rows</p>
      </ListPage>,
    );
    expect(container.querySelector('[data-band="page"]')).toBeNull();
  });
});

describe('DetailPage', () => {
  const detailBase = {
    breadcrumbs: [],
    title: 'Contest 42',
    facts: [
      { id: 'zone', label: 'Zone', value: 'Asia/Bangkok' },
      { id: 'starts', label: 'Starts', value: '09:00' },
    ],
  };

  it('renders identity facts as one band under the tabs, label with value', () => {
    const { container } = render(
      <DetailPage {...detailBase}>
        <p>sections</p>
      </DetailPage>,
    );
    const band = container.querySelector('[data-band="facts"]');
    expect(band).toBeTruthy();
    expect(band?.querySelectorAll('dt')).toHaveLength(2);
    expect(band?.querySelectorAll('dd')).toHaveLength(2);
    expect(band?.textContent).toContain('Asia/Bangkok');
  });

  it('draws no hand frame around the facts', () => {
    const { container } = render(
      <DetailPage {...detailBase} facts={[{ id: 'z', label: 'Zone', value: 'CET' }]}>
        <p>sections</p>
      </DetailPage>,
    );
    expect(container.innerHTML).not.toContain('border-[3px]');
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
  it('renders a section with rows and no empty under it', () => {
    render(
      <BoardPage
        sections={[
          { id: 'a', title: 'Admins', kind: 'admins', rows: <p>ada</p> },
          { id: 'b', title: 'Groups', kind: 'groups', empty: 'no groups' },
        ]}
      />,
    );
    expect(screen.getByText('ada')).toBeTruthy();
    expect(screen.getByText('no groups')).toBeTruthy();
  });

  it('states the empty only for a section that has no rows', () => {
    const { container } = render(
      <BoardPage sections={[{ id: 'a', title: 'Admins', kind: 'admins', rows: <p>ada</p> }]} />,
    );
    // A section with rows must not also assert emptiness: the two together contradict each other.
    expect(container.querySelector('[data-section-empty]')).toBeNull();
  });

  it('marks the empty it does render with its section kind', () => {
    const { container } = render(
      <BoardPage sections={[{ id: 'b', title: 'Groups', kind: 'groups', empty: 'no groups' }]} />,
    );
    expect(container.querySelector('[data-section-empty="groups"]')?.textContent).toBe('no groups');
  });

  it('labels each section by its own title', () => {
    render(
      <BoardPage sections={[{ id: 'a', title: 'Admins', kind: 'admins', rows: <p>ada</p> }]} />,
    );
    expect(screen.getByRole('region', { name: 'Admins' })).toBeTruthy();
  });
});
