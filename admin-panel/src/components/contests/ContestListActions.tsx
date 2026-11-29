'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { HelpCircle, Plus } from 'lucide-react';

import { Button } from '@/components/core/Button';
import { ContestModal } from './ContestModal';

/**
 * The contests list's page actions: documentation, and the one primary create.
 *
 * WHY they live at page level: topic 16 (2026-11-29) decided the page owns the action, and the block
 * card holds content only. The list therefore no longer draws its own title bar with a create
 * button inside it.
 */
export function ContestListActions({
  locale,
  canCreate,
  permissionKeys,
  createLabel,
  documentationLabel,
}: {
  readonly locale: string;
  readonly canCreate: boolean;
  readonly permissionKeys: readonly string[];
  readonly createLabel: string;
  readonly documentationLabel: string;
}): React.JSX.Element {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <Link
        href={`/${locale}/docs#contests`}
        className="inline-flex h-8 w-8 items-center justify-center border border-border text-muted-foreground hover:bg-secondary hover:text-foreground"
        aria-label={documentationLabel}
        title={documentationLabel}
      >
        <HelpCircle className="h-4 w-4" aria-hidden />
      </Link>
      {canCreate ? (
        <Button icon={Plus} onClick={() => setIsOpen(true)}>{createLabel}</Button>
      ) : null}
      <ContestModal
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        contest={null}
        permissionKeys={permissionKeys}
        onSuccess={() => {
          setIsOpen(false);
          router.refresh();
        }}
      />
    </>
  );
}
