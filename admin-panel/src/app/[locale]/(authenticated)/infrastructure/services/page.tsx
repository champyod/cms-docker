import { WiringStudio } from '@/components/infrastructure/wiring-studio/WiringStudio';
import { getDictionary } from '@/i18n';
import { loadContestOptions } from '@/lib/api/server/contests';
import { loadWiringStudioGraph } from '@/lib/api/server/backbone';
import { authorizeRoutePage } from '@/lib/navigation/page-authorization';

export default async function InfrastructureServicesPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<React.JSX.Element> {
  const effective = await authorizeRoutePage('infrastructure.services');

  const [{ locale }, graph, contests] = await Promise.all([
    params,
    loadWiringStudioGraph(),
    loadContestOptions(),
  ]);
  const copy = (await getDictionary(locale)).navigation.infrastructure.services;
  const contestOptions = [...contests].sort((left, right) => left.id - right.id);

  return (
    <WiringStudio
      initialGraph={graph}
      contests={contestOptions}
      permissionKeys={[...effective]}
      title={copy.label}
      description={copy.description}
      route="/infrastructure/services"
    />
  );
}
