import { cn } from '@/lib/utils';

/**
 * A trend line for one count: the shape of the stored events, nothing else.
 *
 * WHY it renders nothing under two points: a line through one point asserts a direction the data does
 * not have. A count whose series is missing is stated as text instead, so the picture never invents a
 * trend the panel cannot prove.
 */
export interface SparklineProps {
  readonly values: readonly number[];
  readonly label: string;
  readonly className?: string;
}

const WIDTH = 64;
const HEIGHT = 18;

export function Sparkline({ values, label, className }: SparklineProps): React.JSX.Element | null {
  if (values.length < 2) return null;
  const highest = Math.max(...values);
  const lowest = Math.min(...values);
  const span = highest - lowest || 1;
  const points = values
    .map((value, index) => {
      const x = values.length === 1 ? 0 : (index / (values.length - 1)) * WIDTH;
      const y = HEIGHT - ((value - lowest) / span) * (HEIGHT - 2) - 1;
      return x.toFixed(1) + ',' + y.toFixed(1);
    })
    .join(' ');
  return (
    <svg
      data-trend="sparkline"
      role="img"
      aria-label={label}
      className={cn('shrink-0 text-foreground', className)}
      width={WIDTH}
      height={HEIGHT}
      viewBox={'0 0 ' + WIDTH + ' ' + HEIGHT}
      fill="none"
    >
      <polyline points={points} stroke="currentColor" strokeWidth={1} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
