import { authorizeRoutePage } from '@/lib/navigation/page-authorization';
import { readBannedAddresses, readLoginActivity, readLoginLockouts } from '@/app/actions/securityBlocks';
import { readLoginExemptions } from '@/app/actions/securityExemptions';
import { BlocksPanel } from '@/components/security/BlocksPanel';
import { BoardPage } from '@/components/patterns/BoardPage';
import { getDictionary } from '@/i18n';
import { readCaptchaStatus } from '@/lib/captcha-status';
import { listLoginSurfaces, surfaceLabels } from '@/lib/security/login-surfaces';

/**
 * Blocks and sign-in: host bans, per-account lockouts, exemptions, sign-in activity and the captcha
 * they fall back to.
 *
 * Each kind is its own section because they answer different questions: a ban is the proxy refusing
 * an address, a lockout is a web server refusing an account, and an exemption tells either to stand
 * down. One list would force a column meaningful for only one of them.
 */
export default async function SecurityBlocksPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<React.JSX.Element> {
  const { locale } = await params;
  await authorizeRoutePage('security.blocks');
  const [banned, lockouts, exemptions, activity] = await Promise.all([
    readBannedAddresses(),
    readLoginLockouts(),
    readLoginExemptions(),
    readLoginActivity(),
  ]);
  const [captcha, dict, surfaces] = await Promise.all([
    readCaptchaStatus(activity.ok),
    getDictionary(locale),
    listLoginSurfaces(),
  ]);
  const copy = dict.security.blocks;
  const labels = surfaceLabels(surfaces);
  const panel = (section: 'banned' | 'lockouts' | 'exemptions' | 'activity' | 'captcha'): React.JSX.Element => (
    <BlocksPanel
      banned={banned}
      lockouts={lockouts}
      exemptions={exemptions}
      activity={activity}
      captcha={captcha}
      captchaCopy={copy}
      labels={labels}
      section={section}
    />
  );
  return (
    <BoardPage
      ownsHeader={false}
      sections={[
        { id: 'banned', title: copy.bannedTitle, kind: 'bans', rows: panel('banned') },
        { id: 'lockouts', title: copy.lockoutsTitle, kind: 'lockouts', rows: panel('lockouts') },
        { id: 'exemptions', title: copy.exemptionsTitle, kind: 'exemptions', rows: panel('exemptions') },
        { id: 'activity', title: copy.activityTitle, kind: 'sign-in', rows: panel('activity') },
        { id: 'captcha', title: copy.captchaSectionTitle, kind: 'challenge', rows: panel('captcha') },
      ]}
    />
  );
}
