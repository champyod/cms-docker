import { ServiceRegistryView } from '@/components/infrastructure/ServiceRegistryView';
import { getDictionary } from '@/i18n';
import { loadContestOptions } from '@/lib/api/server/contests';
import { loadServiceRegistry } from '@/lib/api/server/wiring';
import { authorizeRoutePage } from '@/lib/navigation/page-authorization';

/**
 * The registry screen. WHY the page reads Prisma itself rather than the read action:
 * a server component is already behind authorizeRoutePage, so routing through the
 * action would add a second permission check without adding a boundary.
 */
export default async function InfrastructureServicesPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<React.JSX.Element> {
  const effective = await authorizeRoutePage('infrastructure.services');

  const [{ locale }, { registry, frontVhosts }, contests] = await Promise.all([
    params,
    loadServiceRegistry(),
    loadContestOptions(),
  ]);
  const copy = (await getDictionary(locale)).navigation.infrastructure.services;
  const contestOptions = [...contests].sort((left, right) => left.id - right.id);

  return (
    <ServiceRegistryView
      services={registry.services}
      wirings={registry.wirings}
      exposures={registry.exposures}
      contests={contestOptions}
      title={copy.label}
      description={copy.description}
      permissionKeys={[...effective]}
      frontVhosts={frontVhosts}
    />
  );
}
