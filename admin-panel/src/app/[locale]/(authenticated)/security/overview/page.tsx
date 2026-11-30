import { SecuritySignalCard } from '@/components/security/SecuritySignalCard';
import { DashboardPage } from '@/components/patterns/DashboardPage';
import { getDictionary } from '@/i18n';
import { authorizeRoutePage } from '@/lib/navigation/page-authorization';
import { bucketDailyCounts } from '@/lib/count-trends';
import { readBannedAddresses, readLoginLockouts } from '@/app/actions/securityBlocks';
import { readPatchingCountTrends, readPatchingState } from '@/app/actions/securityPatching';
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
  const [waf, banned, lockouts, tls, patching, trends, dict] = await Promise.all([
    readWafState(),
    readBannedAddresses(),
    readLoginLockouts(),
    readTlsState(),
    // One read feeds these cards, so they cannot disagree with the patching page about what is unresolved.
    readPatchingState(),
    readPatchingCountTrends(),
    getDictionary(locale),
  ]);
  const expiring = tls.lineages.filter((lineage) => lineage.expiresSoon);
  const labels = dict.security.overview.cards;
  const values = dict.security.overview.values;

  return (
    <DashboardPage
      ownsHeader={false}
      state={<SecuritySignalCard digest={patching.signal} locale={locale} copy={dict.security.signal} />}
      countsTitle={dict.security.overviewCountsTitle}
      counts={[
        {
          id: 'waf',
          label: labels.waf,
          value: waf.containerStatus ?? values.notRunning,
          state: waf.containerStatus === 'running' ? { tone: 'success', label: waf.containerStatus } : { tone: 'destructive', label: waf.containerStatus ?? values.notRunning },
          detail: { label: labels.waf, href: '/' + locale + '/security/waf' },
        },
        { id: 'wafAlerts', label: labels.wafAlerts, value: waf.alerts.length, detail: { label: labels.wafAlerts, href: '/' + locale + '/security/waf' } },
        {
          id: 'banned',
          label: labels.banned,
          value: banned.bans.length,
          series: bucketDailyCounts(banned.bans.map((ban) => ban.bannedAt), { days: 14, now: new Date() }),
          detail: { label: labels.banned, href: '/' + locale + '/security/blocks' },
        },
        { id: 'lockouts', label: labels.lockouts, value: lockouts.length, detail: { label: labels.lockouts, href: '/' + locale + '/security/blocks' } },
        { id: 'certsExpiring', label: labels.certsExpiring, value: expiring.length, detail: { label: labels.certsExpiring, href: '/' + locale + '/security/tls' } },
        {
          id: 'hostAgent',
          label: labels.hostAgent,
          value: banned.agentReported ? values.reporting : values.notReporting,
          state: { tone: banned.agentReported ? 'success' : 'destructive', label: banned.agentReported ? values.reporting : values.notReporting },
          detail: { label: labels.hostAgent, href: '/' + locale + '/security/blocks' },
        },
        { id: 'staleImages', label: dict.security.patching.cards.staleImages, value: patching.cards.staleImages, series: trends.openBySource.diun, detail: { label: dict.security.patching.cards.staleImages, href: '/' + locale + '/security/patching' } },
        { id: 'unresolvedCves', label: dict.security.patching.cards.unresolvedCves, value: patching.cards.unresolvedCves, series: trends.openBySource.osv, detail: { label: dict.security.patching.cards.unresolvedCves, href: '/' + locale + '/security/patching' } },
        { id: 'expiredWaivers', label: dict.security.patching.cards.expiredWaivers, value: patching.cards.expiredWaivers, series: trends.expiredWaivers, detail: { label: dict.security.patching.cards.expiredWaivers, href: '/' + locale + '/security/patching' } },
        { id: 'hostOsUpdates', label: dict.security.patching.cards.hostOsUpdates, value: patching.cards.hostOsUpdates, series: trends.hostOsUpdates, detail: { label: dict.security.patching.cards.hostOsUpdates, href: '/' + locale + '/security/patching' } },
      ]}
    />
  );
}
