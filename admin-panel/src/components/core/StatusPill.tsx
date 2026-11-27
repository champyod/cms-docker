'use client';

import { cn } from '@/lib/utils';

export type StatusTone = 'emerald' | 'amber' | 'blue' | 'red' | 'slate';

/** Single tone map for every connection/service/worker status in the panel. */
export function statusTone(status: string): StatusTone {
  switch (status) {
    case 'healthy':
    case 'ready':
    case 'running':
    case 'online':
    case 'connected':
      return 'emerald';
    case 'busy':
    case 'unhealthy':
    case 'connecting':
      return 'amber';
    case 'idle':
    case 'starting':
      return 'blue';
    case 'disconnected':
    case 'offline':
    case 'stopped':
      return 'red';
    case 'unknown':
      return 'slate';
    default:
      return 'red';
  }
}

const DOT_TONE: Record<StatusTone, string> = {
  emerald: 'bg-success',
  amber: 'bg-warning',
  blue: 'bg-info',
  red: 'bg-destructive',
  slate: 'bg-muted-foreground/50',
};

const TEXT_TONE: Record<StatusTone, string> = {
  emerald: 'text-success',
  amber: 'text-warning',
  blue: 'text-info',
  red: 'text-destructive',
  slate: 'text-muted-foreground',
};

interface StatusPillProps {
  status: string;
  label?: React.ReactNode;
  showDot?: boolean;
  className?: string;
  labelClassName?: string;
}

/** One status renderer; the dot is optional when the surrounding row already carries the state. */
export function StatusPill({ status, label, showDot = true, className, labelClassName }: StatusPillProps): React.JSX.Element {
  const tone = statusTone(status);
  return (
    <span className={`inline-flex items-center gap-2 ${className ?? ''}`}>
      {showDot && <span className={`w-2 h-2 rounded-full fill-current ${DOT_TONE[tone]}`} />}
      <span className={cn('font-medium text-xs uppercase', TEXT_TONE[tone], labelClassName)}>{label ?? status.toUpperCase()}</span>
    </span>
  );
}
