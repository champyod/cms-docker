import { authorizeRoutePage } from '@/lib/navigation/page-authorization';
import { loadSecurityBlocks } from '@/lib/api/server/security';
import { BlocksPanel } from '@/components/security/BlocksPanel';
import { getDictionary } from '@/i18n';

export default async function SecurityBlocksPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<React.JSX.Element> {
  const { locale } = await params;
  await authorizeRoutePage('security.blocks');
  const [dict, payload] = await Promise.all([getDictionary(locale), loadSecurityBlocks()]);
  return (
    <BlocksPanel
      banned={payload.banned}
      lockouts={payload.lockouts}
      exemptions={payload.exemptions}
      activity={payload.activity}
      captcha={payload.captcha}
      captchaCopy={dict.security.blocks}
      concealedBody={dict.security.concealed.body}
      labels={payload.labels}
    />
  );
}
