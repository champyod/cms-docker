import { Card } from '@/components/core/Card';
import { LockedSection } from '@/components/core/LockedSection';
import { SecuritySignalCard } from '@/components/security/SecuritySignalCard';
import { getDictionary } from '@/i18n';
import { authorizeRoutePage } from '@/lib/navigation/page-authorization';
import { hasEffectivePermission } from '@/lib/permission-engine';
import { readBannedAddresses, readLoginLockouts } from '@/app/actions/securityBlocks';
import { readPatchingState } from '@/app/actions/securityPatching';
import { readTlsState } from '@/app/actions/securityTls';
import { readWafState } from '@/app/actions/securityWaf';

interface Tile {
  readonly label: string;
  readonly value: string;
}

interface Section {
  readonly key: string;
  readonly title: string;
  /** null means the reader may not read this family, so the section is locked. */
  readonly tiles: readonly Tile[] | null;
}

export default async function SecurityOverviewPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<React.JSX.Element> {
  const { locale } = await params;
  const effective = await authorizeRoutePage('security.overview');
  const canWaf = hasEffectivePermission(effective, 'waf:read');
  const canBan = hasEffectivePermission(effective, 'ban:read');
  const canLockout = hasEffectivePermission(effective, 'lockout:read');
  const canTls = hasEffectivePermission(effective, 'tls:read');
  const canPatching = hasEffectivePermission(effective, 'patching:read');
  const [waf, banned, lockouts, tls, patching, dict] = await Promise.all([
    canWaf ? readWafState() : null,
    canBan ? readBannedAddresses() : null,
    canLockout ? readLoginLockouts() : null,
    canTls ? readTlsState() : null,
    // Why the page action and not a query of its own: the four patching cards must show the
    // same numbers the patching page lists, and two reads would be two definitions of
    // "unresolved" the day one of them changes.
    canPatching ? readPatchingState() : null,
    getDictionary(locale),
  ]);
  const expiring = tls === null ? null : tls.lineages.filter((lineage) => lineage.expiresSoon);
  const labels = dict.security.overview.cards;
  const values = dict.security.overview.values;
  const patchingCards = dict.security.patching.cards;
  const family = dict.navigation.security;
  const concealed = dict.security.concealed.body;
  const sections: readonly Section[] = [
    {
      key: 'waf:read',
      title: family.waf.label,
      tiles:
        waf === null
          ? null
          : [
              { label: labels.waf, value: waf.containerStatus ?? values.notRunning },
              { label: labels.wafAlerts, value: String(waf.alerts.length) },
            ],
    },
    {
      key: 'ban:read',
      title: labels.banned,
      tiles:
        banned === null
          ? null
          : [
              { label: labels.banned, value: String(banned.bans.length) },
              { label: labels.hostAgent, value: banned.agentReported ? values.reporting : values.notReporting },
            ],
    },
    {
      key: 'lockout:read',
      title: labels.lockouts,
      tiles: lockouts === null ? null : [{ label: labels.lockouts, value: String(lockouts.length) }],
    },
    {
      key: 'tls:read',
      title: family.tls.label,
      tiles: tls === null || expiring === null ? null : [{ label: labels.certsExpiring, value: String(expiring.length) }],
    },
    {
      key: 'patching:read',
      title: family.patching.label,
      tiles:
        patching === null
          ? null
          : [
              { label: patchingCards.staleImages, value: String(patching.cards.staleImages) },
              { label: patchingCards.unresolvedCves, value: String(patching.cards.unresolvedCves) },
              { label: patchingCards.expiredWaivers, value: String(patching.cards.expiredWaivers) },
              { label: patchingCards.hostOsUpdates, value: String(patching.cards.hostOsUpdates) },
            ],
    },
  ];
  return (
    <div className="space-y-4">
      {/* The digest leads the surface: it is the one card that answers "does anything need me now",
          and it needs no query of its own — `patching.signal` came with the read above. */}
      {patching === null ? (
        <LockedSection title={family.patching.label} body={concealed} missing={['patching:read']} />
      ) : (
        <SecuritySignalCard digest={patching.signal} locale={locale} copy={dict.security.signal} />
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {sections.flatMap((section) =>
          section.tiles === null
            ? [<LockedSection key={section.key} title={section.title} body={concealed} missing={[section.key]} />]
            : section.tiles.map((tile) => (
                <Card key={tile.label}>
                  <p className="text-sm text-muted-foreground">{tile.label}</p>
                  <p className="mt-1 font-mono text-2xl text-foreground">{tile.value}</p>
                </Card>
              )),
        )}
      </div>
    </div>
  );
}
