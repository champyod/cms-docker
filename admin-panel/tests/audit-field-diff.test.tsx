// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import { AuditDetailContent } from '@/components/audit/AuditDetail';
import type { AuditDict } from '@/components/audit/audit-dict';
import type { AuditDetailRow } from '@/lib/api/contracts';
import en from '@/dictionaries/en.json';

const dict = en.audit as unknown as AuditDict;

const detail: AuditDetailRow = {
  id: '1',
  actor_id: 1,
  actor_name: 'root',
  timestamp: '2026-01-01T00:00:00Z',
  verb: 'contest.update',
  result: 'ok',
  reason: 'typo',
  entity: 'contests',
  entity_id: '7',
  entity_name: 'Contest Seven',
  before_values: { name: 'Old', stop: '10:00' },
  after_values: { name: 'New', stop: '10:00' },
  ip: '127.0.0.1',
  session_id: 's1',
  entry_hash: 'abc',
  prev_hash: 'def',
};

afterEach(() => cleanup());

describe('audit field diff worktable', () => {
  it('shows a field-level before/after diff with Changed only on the changed field', () => {
    render(<AuditDetailContent detail={detail} dict={dict} copiedField={null} onCopy={() => {}} />);

    expect(screen.getByText('name')).toBeTruthy();
    expect(screen.getByText('- Old')).toBeTruthy();
    expect(screen.getByText('+ New')).toBeTruthy();
    expect(screen.getAllByText(en.audit.diffChanged)).toHaveLength(2);
    expect(screen.getByText(en.audit.diffSame)).toBeTruthy();
  });

  it('keeps Raw JSON collapsed until toggled', () => {
    render(<AuditDetailContent detail={detail} dict={dict} copiedField={null} onCopy={() => {}} />);
    expect(screen.queryByText('"Old"')).toBeNull();
    fireEvent.click(screen.getByText(en.audit.rawJson));
    expect(screen.getByText(/"Old"/)).toBeTruthy();
  });
});
