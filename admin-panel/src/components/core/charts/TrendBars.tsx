import React from 'react';

export interface TrendPoint {
  /** The bucket's own name, so a bar is never read without the day it counts. */
  readonly label: string;
  readonly value: number;
}

export interface TrendBarsProps {
  /** Accessible name for the series, e.g. "Submissions per day, last 14 days". */
  readonly label: string;
  readonly points: readonly TrendPoint[];
  readonly formatValue?: (value: number) => string;
  readonly height?: number;
}

const VIEW_W = 1000;
/** A counted day with zero still owns its slot, so a quiet day reads as quiet, not as missing. */
const MIN_BAR_H = 1;
const GAP_RATIO = 0.24;

/**
 * Discrete counts as bars, measured from zero.
 *
 * Why not the line chart: a count per day has no value between days, and a line drawn across those
 * gaps asserts a continuity the data does not have. A bar's length from a zero baseline is also the
 * encoding a reader estimates most accurately.
 */
export function TrendBars({
  label,
  points,
  formatValue = String,
  height = 120,
}: TrendBarsProps): React.JSX.Element {
  const highest = points.reduce(
    (max, point) => (Number.isFinite(point.value) ? Math.max(max, point.value) : max),
    0,
  );
  // Why the guard: an all-zero series would divide by zero and paint full-height bars for nothing.
  const scale = highest > 0 ? highest : 1;
  const slotWidth = points.length > 0 ? VIEW_W / points.length : VIEW_W;
  const barWidth = slotWidth * (1 - GAP_RATIO);

  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${VIEW_W} ${height}`}
      width="100%"
      height={height}
      preserveAspectRatio="none"
    >
      {points.map((point, index) => {
        if (!Number.isFinite(point.value)) return null;
        // A count cannot be negative, so a negative sample is clamped rather than drawn below the axis.
        const barHeight = Math.max(MIN_BAR_H, (Math.max(0, point.value) / scale) * height);
        return (
          <rect
            key={index}
            data-bar={index}
            x={(index * slotWidth + (slotWidth - barWidth) / 2).toFixed(2)}
            y={(height - barHeight).toFixed(2)}
            width={barWidth.toFixed(2)}
            height={barHeight.toFixed(2)}
            fill="var(--primary)"
          >
            <title>{`${point.label}: ${formatValue(point.value)}`}</title>
          </rect>
        );
      })}
    </svg>
  );
}
