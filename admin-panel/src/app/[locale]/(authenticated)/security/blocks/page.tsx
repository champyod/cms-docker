import { authorizeRoutePage } from '@/lib/navigation/page-authorization';
import { hasEffectivePermission } from '@/lib/permission-engine';
import { readBannedAddresses, readLoginActivity, readLoginLockouts } from '@/app/actions/securityBlocks';
import { readLoginExemptions } from '@/app/actions/securityExemptions';
import { BlocksPanel } from '@/components/security/BlocksPanel';
import { getDictionary } from '@/i18n';
import { readCaptchaStatus } from '@/lib/captcha-status';
import { listLoginSurfaces, surfaceLabels } from '@/lib/security/login-surfaces';

export default async function SecurityBlocksPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<React.JSX.Element> {
  const { locale } = await params;
  const effective = await authorizeRoutePage('security.blocks');
  const canBan = hasEffectivePermission(effective, 'ban:read');
  const canLockout = hasEffectivePermission(effective, 'lockout:read');
  const [banned, lockouts, exemptions, activity] = await Promise.all([
    canBan ? readBannedAddresses() : null,
    canLockout ? readLoginLockouts() : null,
    canLockout ? readLoginExemptions() : null,
    canLockout ? readLoginActivity() : null,
  ]);
  const [captcha, dict, surfaces] = await Promise.all([
    activity === null ? null : readCaptchaStatus(activity.ok),
    getDictionary(locale),
    listLoginSurfaces(),
  ]);
  return (
    <BlocksPanel
      banned={banned}
      lockouts={lockouts}
      exemptions={exemptions}
      activity={activity}
      captcha={captcha}
      captchaCopy={dict.security.blocks}
      concealedBody={dict.security.concealed.body}
      labels={surfaceLabels(surfaces)}
    />
  );
}
