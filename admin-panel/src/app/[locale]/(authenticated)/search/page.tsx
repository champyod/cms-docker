import { hasEffectivePermission } from '@/lib/permission-engine';
import { getRoutePermissions } from '@/lib/navigation/page-authorization';
import { notFound } from 'next/navigation';
import SearchClient from './SearchClient';

export default async function SearchPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  await params;
  const effective = await getRoutePermissions();
  const hasPermission = hasEffectivePermission(effective, 'all:all');

  // Why: return 404 for forbidden access so existence is indistinguishable from missing page
  if (!hasPermission) {
    notFound();
  }

  return <SearchClient />;
}
