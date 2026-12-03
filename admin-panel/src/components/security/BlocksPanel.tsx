'use client';

import { useState } from 'react';

import {
  clearLoginActivity,
  queueUnban,
  unlockLoginLockout,
  type BannedAddressView,
  type LoginActivityResult,
} from '@/app/actions/securityBlocks';
import { Button } from '@/components/core/Button';
import { Input } from '@/components/core/Input';
import { ReasonDialog } from '@/components/core/ReasonDialog';
import { CaptchaStatusCard } from '@/components/security/CaptchaStatusCard';
import { ExemptionsPanel } from '@/components/security/ExemptionsPanel';
import { LoginActivityCard } from '@/components/security/LoginActivityCard';
import { useReasonPrompt } from '@/hooks/useReasonPrompt';
import { fillPlaceholders } from '@/lib/fill-placeholders';
import type { CaptchaStatus } from '@/lib/captcha-status';
import type { Dictionary } from '@/lib/dictionary';
import type { SecurityBlock } from '@/lib/security/block-ledger';

/** Which record kind this instance draws; the page mounts one instance per kind. */
export type BlocksSection = 'banned' | 'lockouts' | 'exemptions' | 'activity' | 'captcha';

interface BlocksPanelProps {
  readonly section: BlocksSection;
  readonly banned: BannedAddressView;
  readonly lockouts: readonly SecurityBlock[];
  readonly exemptions: readonly SecurityBlock[];
  readonly activity: LoginActivityResult;
  readonly captcha: CaptchaStatus;
  readonly captchaCopy: Dictionary['security']['blocks'];
  readonly labels: Readonly<Record<string, string>>;
}

// The native select is the one control with no core wrapper, so it carries the
// same field surface the Input adapter uses rather than a bare browser default.
const SELECT_SURFACE =
  'flex h-11 w-full rounded-none border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:outline-[length:var(--focus-ring-width)] focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-45';

export function BlocksPanel({ section, banned, lockouts, exemptions, activity, captcha, captchaCopy, labels }: BlocksPanelProps): React.JSX.Element {
  const copy = captchaCopy;
  const prompt = useReasonPrompt();
  const [manualJail, setManualJail] = useState('');
  const [manualIp, setManualIp] = useState('');
  const activeJail = manualJail === '' ? (banned.jailNames[0] ?? '') : manualJail;
  const activeIp = manualIp.trim();
  const canQueueManual = activeJail !== '' && activeIp.length > 0;

  return (
    <div className="space-y-4">
      {prompt.feedback !== null && <p className="text-sm text-muted-foreground">{prompt.feedback}</p>}

      {section === 'banned' && (
        <div>
          {!banned.agentReported && (
            <p className="mb-3 text-sm text-warning">{copy.agentSilent}</p>
          )}
          {banned.bans.length === 0 ? (
            <p className="text-sm text-muted-foreground">{copy.bannedEmpty}</p>
          ) : (
            <ul className="space-y-2">
              {banned.bans.map((ban) => (
                <li key={`${ban.jail}/${ban.ip}`} className="flex flex-wrap items-center justify-between gap-2 border border-border p-3">
                  <span className="font-mono text-sm">{ban.ip}, {ban.jail}</span>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      prompt.ask({
                        title: fillPlaceholders(copy.unbanTitle, { ip: ban.ip }),
                        description: fillPlaceholders(copy.unbanDescription, { ip: ban.ip, jail: ban.jail }),
                        submitLabel: copy.queueUnban,
                        run: (reason) => queueUnban(ban.jail, ban.ip, reason),
                      })
                    }
                  >
                    {copy.unban}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 space-y-3 border-t border-border pt-4">
            <p className="text-sm font-medium">{copy.queueByAddress}</p>
            <div className="flex flex-wrap items-end gap-2">
              {banned.jailNames.length > 0 && (
                <label className="space-y-1.5">
                  <span className="ml-1 block text-sm font-medium text-foreground">{copy.jail}</span>
                  <select
                    className={SELECT_SURFACE}
                    value={activeJail}
                    onChange={(event) => setManualJail(event.target.value)}
                  >
                    {banned.jailNames.map((jail) => (
                      <option key={jail} value={jail}>{jail}</option>
                    ))}
                  </select>
                </label>
              )}
              <div className="w-56">
                <Input label={copy.ipAddress} value={manualIp} onChange={(event) => setManualIp(event.target.value)} placeholder={copy.ipPlaceholder} />
              </div>
              <Button
                size="sm"
                variant="secondary"
                disabled={!canQueueManual}
                onClick={() =>
                  prompt.ask({
                    title: fillPlaceholders(copy.unbanTitle, { ip: activeIp }),
                    description: fillPlaceholders(copy.unbanDescription, { ip: activeIp, jail: activeJail }),
                    submitLabel: copy.queueUnban,
                    run: (reason) => queueUnban(activeJail, activeIp, reason),
                  })
                }
              >
                {copy.queueUnban}
              </Button>
            </div>
          </div>
        </div>
      )}

      {section === 'exemptions' && <ExemptionsPanel exemptions={exemptions} />}

      {section === 'captcha' && <CaptchaStatusCard status={captcha} copy={copy} />}

      {section === 'activity' && (
        <LoginActivityCard
          activity={activity}
          labels={labels}
          onClear={(key) =>
            prompt.ask({
              title: fillPlaceholders(copy.clearCounterTitle, { key }),
              description: fillPlaceholders(copy.clearCounterDescription, { key }),
              submitLabel: copy.clearCounter,
              run: (reason) => clearLoginActivity(key, reason),
            })
          }
        />
      )}

      {section === 'lockouts' && (
        <div>
          {lockouts.length === 0 ? (
            <p className="text-sm text-muted-foreground">{copy.lockoutsEmpty}</p>
          ) : (
            <ul className="space-y-2">
              {lockouts.map((lockout) => {
                const subject = lockout.subject ?? '';
                const ip = lockout.ip ?? 'local';
                return (
                  <li key={lockout.id} className="flex flex-wrap items-center justify-between gap-2 border border-border p-3">
                    <span className="font-mono text-sm">
                      {lockout.subject ?? copy.unknownSubject}, {lockout.ip ?? copy.localAddress}, {copy.until}{' '}
                      {lockout.expiresAt === null ? copy.unknownTime : lockout.expiresAt.toISOString()}
                    </span>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        prompt.ask({
                          title: fillPlaceholders(copy.unlockTitle, { subject: subject || copy.thisAccount }),
                          description: fillPlaceholders(copy.unlockDescription, { subject: subject || copy.thisAccount, ip }),
                          submitLabel: copy.unlock,
                          run: (reason) => unlockLoginLockout(subject, ip, reason),
                        })
                      }
                    >
                      {copy.unlock}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      <ReasonDialog request={prompt.request} onClose={prompt.close} onSubmit={prompt.submit} />
    </div>
  );
}
