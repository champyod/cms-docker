// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import { ServiceOutageCard, ServiceStatusTable } from '@/components/resources/ServiceStatusTable';
import type { Dictionary } from '@/lib/dictionary';
import type { ServiceStatus } from '@/lib/api/contracts';
import en from '@/dictionaries/en.json';

const copy = (en as unknown as Dictionary).dashboard.serviceStatus;
const row = (id: string, name: string, status: 'ok' | 'degraded' | 'unknown', latencyMs: number) => ({
  id,
  name,
  role: 'service',
  status,
  latencyMs,
  p50Ms: latencyMs,
  p95Ms: latencyMs,
  check: 'health',
  error: null,
  updatedAt: '14:22:08',
});
const data: ServiceStatus = {
  status: 'degraded',
  running: 2,
  total: 3,
  services: [
    row('cms-evaluation', 'Evaluation workers', 'degraded', 1420),
    row('cms-api', 'Admin API', 'ok', 6),
    row('cms-db', 'Database', 'ok', 3),
  ],
};

afterEach(() => cleanup());

describe('service status table', () => {
  it('prints the summary once, tints faults, and leaves healthy state cells to the sr text', () => {
    const { container } = render(<ServiceStatusTable data={data} copy={copy} />);
    expect(screen.getByText(copy.oneDegraded)).toBeTruthy();
    expect(container.querySelectorAll('.bg-warning-surface')).toHaveLength(1);
    expect(screen.getAllByText(copy.running)).toHaveLength(2);
    expect(screen.queryByText(copy.degraded)).toBeTruthy();
  });

  it('opens row diagnostics on click', () => {
    render(<ServiceStatusTable data={data} copy={copy} />);
    fireEvent.click(screen.getByRole('button', { name: /Evaluation workers/ }));
    expect(screen.getByText(/health/)).toBeTruthy();
    expect(screen.getByText(/14:22:08/)).toBeTruthy();
  });

  it('renders the outage card with the ticket-stub reference action', () => {
    render(<ServiceOutageCard data={{ ...data, status: 'down' }} copy={copy} />);
    expect(screen.getByText(copy.outageTitle)).toBeTruthy();
    expect(screen.getByText(copy.tryAgain)).toBeTruthy();
    expect(screen.getByText(copy.reference)).toBeTruthy();
  });
});
