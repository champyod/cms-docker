import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { Table, TableBody, TableCell, TableRow } from '@/components/core/Table';

function render(props: { caption?: string }): string {
  return renderToStaticMarkup(
    <Table {...props}>
      <TableBody>
        <TableRow>
          <TableCell>one</TableCell>
        </TableRow>
      </TableBody>
    </Table>,
  );
}

describe('table caption', () => {
  it('states what the table holds, before the rows', () => {
    const markup = render({ caption: 'Contests, newest first' });
    expect(markup).toContain('<caption');
    expect(markup).toContain('Contests, newest first');
    // A caption belongs inside the table and before the body, or it is not a caption.
    expect(markup.indexOf('<caption')).toBeLessThan(markup.indexOf('<tbody'));
  });

  it('renders no caption element when none is given', () => {
    // The opt-out is real: a table embedded in prose that already names itself needs no second label.
    expect(render({})).not.toContain('<caption');
  });
});
