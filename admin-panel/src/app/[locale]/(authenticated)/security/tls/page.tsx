import { authorizeRoutePage } from '@/lib/navigation/page-authorization';
import { readTlsState } from '@/app/actions/securityTls';
import { TlsPanel } from '@/components/security/TlsPanel';
import { getDictionary } from '@/i18n';

export default async function SecurityTlsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<React.JSX.Element> {
  await authorizeRoutePage('security.tls');
  const [{ locale }, state] = await Promise.all([
    params,
    readTlsState(),
  ]);
  const dict = await getDictionary(locale);
  return <TlsPanel state={state} copy={dict.security.tls} />;
}
