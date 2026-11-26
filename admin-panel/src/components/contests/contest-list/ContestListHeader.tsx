'use client';

import Link from 'next/link';
import { Plus, HelpCircle } from 'lucide-react';
import { Button } from '@/components/core/Button';
import { useDictionary } from '@/hooks/useDictionary';

interface Props { locale: string; canManage: boolean; onCreate: () => void; }

export function ContestListHeader({ locale, canManage, onCreate }: Props) {
  const dict = useDictionary();
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-center gap-3">
        <h2 className="text-lg font-medium tracking-tight text-foreground">{dict.contests.allContests}</h2>
        <Link
          href={`/${locale}/docs#contests`}
          className="flex h-11 w-11 items-center justify-center rounded-full p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          title={dict.contests.list.documentation}
        >
          <HelpCircle className="h-4 w-4" />
          <span className="sr-only">{dict.contests.list.documentation}</span>
        </Link>
      </div>
      {canManage && (
        <Button variant="positive" icon={Plus} onClick={onCreate}>{dict.contests.list.create}</Button>
      )}
    </div>
  );
}
