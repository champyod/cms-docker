import { authorizeRoutePage } from '@/lib/navigation/page-authorization';
import { loadWafState } from '@/lib/api/server/security';
import { WafPanel } from '@/components/security/WafPanel';

export default async function SecurityWafPage(): Promise<React.JSX.Element> {
  await authorizeRoutePage('security.waf');
  const state = await loadWafState();
  return <WafPanel state={state} />;
}
