import { cn } from '@/lib/utils';

/**
 * The shell's backdrop.
 *
 * WHY it is painted from tokens rather than a fixed gradient: the panel serves light, dark, high
 * contrast and both densities, and a fixed dark gradient made every one of them dark. A page that
 * cannot be light is a mode the gate cannot measure.
 */
export function PageBackground({
  className,
  children,
  ...rest
}: React.HTMLAttributes<HTMLDivElement>): React.JSX.Element {
  // The rest props stay spread: the shell needs a stable identity attribute on this element.
  return (
    <div
      {...rest}
      className={cn('relative min-h-screen overflow-hidden bg-background text-foreground', className)}
    >
      {children}
    </div>
  );
}

/** The signed-out backdrop: the same ground, without the shell's overflow guards. */
export function AuthBackground({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background p-4 text-foreground">
      {children}
    </div>
  );
}
