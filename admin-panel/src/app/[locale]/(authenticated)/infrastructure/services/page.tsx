import { WiringStudio } from '@/components/infrastructure/wiring-studio/WiringStudio';
import { loadContestOptions } from '@/lib/api/server/contests';
import { loadWiringStudioGraph } from '@/lib/api/server/backbone';
import { authorizeRoutePage } from '@/lib/navigation/page-authorization';

export default async function InfrastructureServicesPage(): Promise<React.JSX.Element> {
  const effective = await authorizeRoutePage('infrastructure.services');

  const [graph, contests] = await Promise.all([loadWiringStudioGraph(), loadContestOptions()]);
  const contestOptions = [...contests].sort((left, right) => left.id - right.id);

  return (
    <WiringStudio
      initialGraph={graph}
      contests={contestOptions}
      permissionKeys={[...effective]}
      route="/infrastructure/services"
    />
  );
}
