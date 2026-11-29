import { cn } from '@/lib/utils';

interface MobileCardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
}

export function MobileCard({ className, children, ...props }: MobileCardProps) {
  return (
    <div className={cn('border border-border bg-card p-4 shadow-[var(--shadow-hard)]', className)} {...props}>
      {children}
    </div>
  );
}

interface MobileCardRowProps {
  label: string;
  value: React.ReactNode;
  className?: string;
}

export function MobileCardRow({ label, value, className }: MobileCardRowProps) {
  return (
    <div className={cn('flex items-center justify-between gap-3 py-1.5 text-sm', className)}>
      <span className="text-muted-foreground">{label}</span>
      {/* A block wrapper, not a span: a column's render may return a <div>, and a
          div inside a span is invalid HTML that hydrates differently on the client. */}
      <div className="min-w-0 text-right font-medium text-foreground">{value}</div>
    </div>
  );
}
