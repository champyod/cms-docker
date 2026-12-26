'use client';

import { useState } from 'react';

import { saveRankingCredits } from '@/lib/api/ranking';
import { Button } from '@/components/core/Button';
import { InlineAlert } from '@/components/core/InlineAlert';
import { TextareaField } from '@/components/core/FormField';
import { useAppRouter } from '@/hooks/useAppRouter';
import type { Dictionary } from '@/lib/dictionary';

const CREDIT_ROWS = 12;

export interface RankingCreditsFormProps {
  readonly copy: Dictionary['ranking']['credits'];
  readonly initialCredits: string;
}

export function RankingCreditsForm({ copy, initialCredits }: RankingCreditsFormProps): React.JSX.Element {
  const [credits, setCredits] = useState(initialCredits);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useAppRouter();

  const save = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const result = await saveRankingCredits(credits);
      if (!result.success) {
        setError(result.error ?? copy.save);
        return;
      }
      router.refresh();
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(event) => void save(event)} className="flex flex-col gap-4">
      <TextareaField
        id="ranking-credits"
        label={copy.field}
        hint={copy.hint}
        name="credits"
        rows={CREDIT_ROWS}
        value={credits}
        onChange={(event) => setCredits(event.target.value)}
        className="font-mono"
      />
      {error !== null ? (
        <InlineAlert tone="destructive" density="compact">
          {error}
        </InlineAlert>
      ) : null}
      <Button type="submit" variant="positive" loading={saving} disabled={saving}>
        {copy.save}
      </Button>
    </form>
  );
}
