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
    // Why the page action and not a query of its own: the four patching cards must show the
    // same numbers the patching page lists, and two reads would be two definitions of
    // "unresolved" the day one of them changes.
    readPatchingState(),
    getDictionary(locale),
  ]);
  const expiring = tls.lineages.filter((lineage) => lineage.expiresSoon);
  const labels = dict.security.overview.cards;
  const values = dict.security.overview.values;

  return (
    <DashboardPage
      breadcrumbs={[]}
      ownsHeader={false}
      state={<SecuritySignalCard digest={patching.signal} locale={locale} copy={dict.security.signal} />}
      totals={[
        { label: labels.waf, value: waf.containerStatus ?? values.notRunning },
        { label: labels.wafAlerts, value: waf.alerts.length },
        { label: labels.banned, value: banned.bans.length },
        { label: labels.lockouts, value: lockouts.length },
        { label: labels.certsExpiring, value: expiring.length },
        { label: labels.hostAgent, value: banned.agentReported ? values.reporting : values.notReporting },
        { label: dict.security.patching.cards.staleImages, value: patching.cards.staleImages },
        { label: dict.security.patching.cards.unresolvedCves, value: patching.cards.unresolvedCves },
        { label: dict.security.patching.cards.expiredWaivers, value: patching.cards.expiredWaivers },
        { label: dict.security.patching.cards.hostOsUpdates, value: patching.cards.hostOsUpdates },
      ]}
    />
  );
}
