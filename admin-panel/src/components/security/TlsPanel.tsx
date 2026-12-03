'use client';

import { StateChip } from '@/components/core/StateChip';
import type { Dictionary } from '@/lib/dictionary';
import { fillPlaceholders } from '@/lib/fill-placeholders';
import { useState, useTransition } from 'react';

import { requestCertificateRenewal, type TlsState } from '@/app/actions/securityTls';
import { Button } from '@/components/core/Button';
import { Card } from '@/components/core/Card';
import { Input } from '@/components/core/Input';
import { PANEL_FRAME } from '@/components/core/surfaces';

interface TlsPanelProps {
  readonly state: TlsState;
  /** The words this panel renders; it is a server component with no dictionary of its own. */
  readonly copy: Dictionary['security']['tls'];
}

export function TlsPanel({ state, copy }: TlsPanelProps): React.JSX.Element {
  const [reason, setReason] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const isBlocked = pending || reason.trim().length === 0;

  function handleRenew(): void {
    startTransition(async () => {
      const result = await requestCertificateRenewal(reason);
      setFeedback(result.success ? (result.message ?? 'Done') : (result.error ?? 'Failed'));
    });
  }

  return (
    <div className="space-y-4">
      <Card>
        <dl className="grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-sm text-muted-foreground">TLS proxy</dt>
            <dd className="font-mono text-sm">{state.proxyStatus ?? 'not running'}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">{copy.certbot}</dt>
            <dd className="font-mono text-sm">{state.certbotStatus ?? copy.certbotStopped}</dd>
          </div>
        </dl>
      </Card>

      <Card>
        <h2 className="mb-3 text-lg font-medium">{copy.lineagesTitle}</h2>
        {state.lineages.length === 0 ? (
          <p className="text-sm text-muted-foreground">{copy.lineagesEmpty}</p>
        ) : (
          <ul className="space-y-2">
            {state.lineages.map((lineage) => (
              <li key={lineage.lineage} className={PANEL_FRAME}>
                <p className="font-mono text-sm">{lineage.lineage}</p>
                <p className="text-xs text-muted-foreground">{lineage.subject}</p>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                  {fillPlaceholders(copy.expires, { date: lineage.validTo, days: lineage.daysRemaining })}
                  {lineage.expiresSoon && <StateChip tone="warning" label={copy.expiringBadge} />}
                </p>
              </li>
            ))}
          </ul>
        )}
        {state.unreadableLineages.length > 0 && (
          <p className="mt-3 text-sm text-muted-foreground"><StateChip tone="warning" label={copy.unreadable} /> {state.unreadableLineages.join(', ')}</p>
        )}
      </Card>

      <Card>
        <Input label="Reason (required)" value={reason} onChange={(event) => setReason(event.target.value)} />
        <div className="mt-4">
          <Button loading={pending} disabled={isBlocked} onClick={handleRenew}>
            Queue certificate renewal
          </Button>
        </div>
        {feedback !== null && <p className="mt-3 text-sm text-muted-foreground">{feedback}</p>}
        <p className="mt-3 text-xs text-muted-foreground">
          Renewal runs on the host through scripts/__domain.sh, on the security agent&apos;s next tick.
        </p>
      </Card>
    </div>
  );
}
