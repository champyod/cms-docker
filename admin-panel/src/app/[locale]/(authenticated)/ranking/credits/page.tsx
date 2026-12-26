import { loadRankingAppearance } from '@/lib/api/server/ranking';
import { Card } from '@/components/core/Card';
import { Stack } from '@/components/core/Layout';
import { Text } from '@/components/core/Typography';
import { RankingCreditsForm } from '@/components/ranking/RankingCreditsForm';
import { getDictionary } from '@/i18n';
import { authorizeRoutePage } from '@/lib/navigation/page-authorization';

export default async function RankingCreditsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<React.JSX.Element> {
  const [{ locale }, effective] = await Promise.all([
    params,
    authorizeRoutePage('ranking.credits'),
  ]);
  const copy = (await getDictionary(locale)).ranking;
  const appearance = await loadRankingAppearance();
  const canEdit = effective.has('ranking:appearance');
  return (
    <Stack gap={6}>
      {canEdit ? (
        <Card className="space-y-4">
          <Text as="h2" variant="h3">
            {copy.credits.title}
          </Text>
          <RankingCreditsForm copy={copy.credits} initialCredits={appearance.credits} />
        </Card>
      ) : null}
    </Stack>
  );
}
