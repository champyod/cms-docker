'use client';

import { EmptyState } from '@/components/core/EmptyState';

export function TaskTabError({ title, reset }: { title: string; reset: () => void }): React.JSX.Element {
  return <EmptyState title={title} actionLabel="Retry" onAction={reset} />;
}
