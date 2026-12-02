import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils';

// The adapter vocabulary keeps the product API and the single class source two layers apart.
const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap text-sm font-medium shrink-0 outline-none focus-visible:outline-[length:var(--focus-ring-width)] focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 [&_svg]:shrink-0 transition-[background-color,color,border-color] duration-[var(--motion-fast)] ease-[var(--ease-standard)] motion-reduce:transition-none",
  {
    variants: {
      variant: {
        default: 'bg-primary-surface text-primary-surface-foreground border border-border shadow-[var(--stroke-shadow)_var(--ink)] hover:bg-background hover:text-primary active:bg-foreground active:text-background',
        primaryOutline: 'bg-transparent text-primary border border-border shadow-[var(--stroke-shadow)_var(--ink)] hover:bg-background hover:text-primary active:bg-foreground active:text-background',
        destructive: 'bg-destructive-surface text-destructive-surface-foreground border border-border shadow-[var(--stroke-shadow)_var(--ink)] hover:bg-background hover:text-primary active:bg-foreground active:text-background',
        destructiveOutline: 'bg-transparent text-destructive border border-border shadow-[var(--stroke-shadow)_var(--ink)] hover:bg-background hover:text-primary active:bg-foreground active:text-background',
        secondary: 'bg-secondary text-secondary-foreground border border-border shadow-[var(--stroke-shadow)_var(--ink)] hover:bg-background hover:text-primary active:bg-foreground active:text-background',
        ghost: 'bg-transparent text-foreground border border-transparent hover:border-border hover:bg-background hover:text-primary active:bg-foreground active:text-background',
        link: 'text-primary underline-offset-4 border-0 shadow-none hover:underline hover:bg-transparent hover:text-primary active:bg-transparent active:text-primary',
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
