import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils';

// Why the adapter vocabulary: a core wrapper maps its public variant names onto
// these, so the product API and the only class source for a button stay two
// layers apart instead of shipping a second copy of the same look.
const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap text-sm font-medium shrink-0 outline-none focus-visible:outline-[length:var(--focus-ring-width)] focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 [&_svg]:shrink-0 transition-[transform,box-shadow] duration-[var(--motion-fast)] ease-[var(--ease-standard)] motion-reduce:transition-none motion-reduce:transform-none",
  {
    variants: {
      variant: {
        default: 'bg-primary-surface text-primary-foreground border-[3px] border-[var(--ink)] shadow-[var(--stroke-shadow)_var(--ink)] hover:-translate-x-px hover:-translate-y-px hover:shadow-[var(--stroke-shadow-hover)_var(--ink)] active:translate-x-[var(--press)] active:translate-y-[var(--press)] active:shadow-[var(--stroke-shadow-press)_var(--ink)]',
        primaryOutline:
          'bg-transparent text-primary border-[3px] border-[var(--ink)] shadow-[var(--stroke-shadow)_var(--ink)] hover:-translate-x-px hover:-translate-y-px hover:shadow-[var(--stroke-shadow-hover)_var(--ink)] active:translate-x-[var(--press)] active:translate-y-[var(--press)] active:shadow-[var(--stroke-shadow-press)_var(--ink)]',
        destructive:
          'bg-destructive-surface text-destructive-foreground border-[3px] border-[var(--ink)] shadow-[var(--stroke-shadow)_var(--ink)] hover:-translate-x-px hover:-translate-y-px hover:shadow-[var(--stroke-shadow-hover)_var(--ink)] active:translate-x-[var(--press)] active:translate-y-[var(--press)] active:shadow-[var(--stroke-shadow-press)_var(--ink)]',
        destructiveOutline:
          'bg-transparent text-destructive border-[3px] border-[var(--ink)] shadow-[var(--stroke-shadow)_var(--ink)] hover:-translate-x-px hover:-translate-y-px hover:shadow-[var(--stroke-shadow-hover)_var(--ink)] active:translate-x-[var(--press)] active:translate-y-[var(--press)] active:shadow-[var(--stroke-shadow-press)_var(--ink)]',
        secondary:
          'bg-secondary text-secondary-foreground border-[3px] border-[var(--ink)] shadow-[var(--stroke-shadow)_var(--ink)] hover:-translate-x-px hover:-translate-y-px hover:shadow-[var(--stroke-shadow-hover)_var(--ink)] active:translate-x-[var(--press)] active:translate-y-[var(--press)] active:shadow-[var(--stroke-shadow-press)_var(--ink)]',
        ghost: 'bg-transparent text-foreground border-[3px] border-transparent hover:border-[var(--ink)] hover:bg-muted',
        link: 'text-primary underline-offset-4 hover:underline border-0 shadow-none hover:translate-x-0 hover:translate-y-0 active:translate-x-0 active:translate-y-0',
      },
      size: {
        sm: 'h-11 gap-1.5 px-3 text-sm rounded-none',
        md: 'h-11 px-4 py-2 rounded-none',
        lg: 'h-12 px-6 text-lg rounded-none',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'md',
    },
  }
);

type ButtonRecipeProps = VariantProps<typeof buttonVariants>;

export type ButtonVariantName = NonNullable<ButtonRecipeProps['variant']>;
export type ButtonSizeName = NonNullable<ButtonRecipeProps['size']>;

function Button({
  className,
  variant,
  size,
  asChild = false,
  children,
  ...props
}: React.ComponentProps<'button'> &
  ButtonRecipeProps & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot : 'button';
  const isEmpty = children === null || children === undefined;
  if (isEmpty && !asChild) {
    return (
      <Comp data-slot="button" className={cn(buttonVariants({ variant, size, className }))} aria-label="No action available" {...props}>
        No action available
      </Comp>
    );
  }
  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    >
      {children}
    </Comp>
  );
}

export { Button, buttonVariants };
