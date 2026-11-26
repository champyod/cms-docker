import { SecuritySignalCard } from '@/components/security/SecuritySignalCard';
import { DashboardPage } from '@/components/patterns/DashboardPage';
import { getDictionary } from '@/i18n';
import { authorizeRoutePage } from '@/lib/navigation/page-authorization';
import { readBannedAddresses, readLoginLockouts } from '@/app/actions/securityBlocks';
import { readPatchingState } from '@/app/actions/securityPatching';
import { readTlsState } from '@/app/actions/securityTls';
import { readWafState } from '@/app/actions/securityWaf';

/**
 * Security overview: the digest first, then the counts behind it.
 *
 * This is a dashboard, not a board: it answers "does anything need me now" before it states how
 * many bans, lockouts and certificates exist. Every count is a fact and stays neutral — the only
 * colour on the page comes from the digest, which is the one element that carries a verdict.
 */
export default async function SecurityOverviewPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<React.JSX.Element> {
  const { locale } = await params;
  await authorizeRoutePage('security.overview');
  const [waf, banned, lockouts, tls, patching, dict] = await Promise.all([
    readWafState(),
    readBannedAddresses(),
    readLoginLockouts(),
    readTlsState(),
    // One read feeds these cards, so they cannot disagree with the patching page about what is unresolved.
    readPatchingState(),
    getDictionary(locale),
  ]);
  const expiring = tls.lineages.filter((lineage) => lineage.expiresSoon);
  const labels = dict.security.overview.cards;
  const values = dict.security.overview.values;

  return (
    <DashboardPage
      ownsHeader={false}
      state={<SecuritySignalCard digest={patching.signal} locale={locale} copy={dict.security.signal} />}
      totals={[
        { id: 'waf', label: labels.waf, value: waf.containerStatus ?? values.notRunning },
        { id: 'wafAlerts', label: labels.wafAlerts, value: waf.alerts.length },
        { id: 'banned', label: labels.banned, value: banned.bans.length },
        { id: 'lockouts', label: labels.lockouts, value: lockouts.length },
        { id: 'certsExpiring', label: labels.certsExpiring, value: expiring.length },
        { id: 'hostAgent', label: labels.hostAgent, value: banned.agentReported ? values.reporting : values.notReporting },
        { id: 'staleImages', label: dict.security.patching.cards.staleImages, value: patching.cards.staleImages },
        { id: 'unresolvedCves', label: dict.security.patching.cards.unresolvedCves, value: patching.cards.unresolvedCves },
        { id: 'expiredWaivers', label: dict.security.patching.cards.expiredWaivers, value: patching.cards.expiredWaivers },
        { id: 'hostOsUpdates', label: dict.security.patching.cards.hostOsUpdates, value: patching.cards.hostOsUpdates },
      ]}
    />
  );
}
