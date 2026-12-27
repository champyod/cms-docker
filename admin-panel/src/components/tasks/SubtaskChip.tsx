'use client';

import { useDraggable } from '@dnd-kit/react';
import { GripVertical } from 'lucide-react';

export function SubtaskChip({ codename }: { codename: string }): React.JSX.Element {
  const { ref, isDragging } = useDraggable({ id: codename, data: { codename } });
  return (
    <span
      ref={ref}
      role="button"
      tabIndex={0}
      aria-label={`Move ${codename}`}
      data-dragging={isDragging ? 'true' : 'false'}
      title={codename}
      className="inline-flex min-h-8 cursor-grab items-center gap-1 border border-border bg-card px-2 py-1 text-xs text-foreground transition-colors hover:border-ring active:cursor-grabbing data-[dragging=true]:opacity-40"
    >
      <GripVertical className="h-3 w-3 text-muted-foreground" />
      {codename}
    </span>
  );
}
