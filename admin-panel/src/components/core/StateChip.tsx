import { cn } from '@/lib/utils';

/**
 * One state, one chip.
 *
 * Topic 3 (2026-11-27) decided a status reads as an outline chip by default, with a dot beside it in a
 * row and a filled block only where it must shout. Topic 17 decided a row states its state in one chip.
 * The dot is not decoration: it is the second channel that survives greyscale and colour blindness, and
 * the word beside it is the first one.
 *
 * WHY one component: a list that draws its own chip is a second chip vocabulary. Two badges on one row
 * is the failure this closes (state plus a second flag wherever a flag happened to matter).
 */
export type StateTone = 'success' | 'warning' | 'neutral' | 'destructive' | 'info';

const TONE_CLASS: Readonly<Record<StateTone, string>> = {
  success: 'border-success text-success',
  warning: 'border-warning text-warning',
  neutral: 'border-border text-muted-foreground',
  destructive: 'border-destructive text-destructive',
  info: 'border-info text-info',
};

const DOT_CLASS: Readonly<Record<StateTone, string>> = {
  success: 'bg-success',
  warning: 'bg-warning',
  neutral: 'bg-muted-foreground',
  destructive: 'bg-destructive',
  info: 'bg-info',
};

export interface StateChipProps {
  readonly tone: StateTone;
  /** The state, one word. Colour never carries it alone. */
  readonly label: string;
  readonly className?: string;
}

export function StateChip({ tone, label, className }: StateChipProps): React.JSX.Element {
  return (
    <span
      data-chip="state"
      className={cn('inline-flex items-center gap-1.5 border bg-transparent px-2 py-0.5 text-xs', TONE_CLASS[tone], className)}
    >
      <i aria-hidden className={cn('inline-block size-1.5', DOT_CLASS[tone])} />
      {label}
    </span>
  );
}
