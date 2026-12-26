import { authorizeRoutePage } from '@/lib/navigation/page-authorization';
import { loadTlsState } from '@/lib/api/server/security';
import { TlsPanel } from '@/components/security/TlsPanel';

export default async function SecurityTlsPage(): Promise<React.JSX.Element> {
  await authorizeRoutePage('security.tls');
  const state = await loadTlsState();
  return <TlsPanel state={state} />;
}
