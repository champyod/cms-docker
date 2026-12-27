import * as React from 'react';
import { useRender } from '@base-ui/react/use-render';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils';

// Why the adapter vocabulary: a core wrapper maps its public variant names onto
// these, so the product API and the only class source for a button stay two
// layers apart instead of shipping a second copy of the same look.
//
// Row 8 states: hover flips the fill to the ground with accent ink, press flips it to ink, focus
// is the shared 3px accent ring at 2px offset, disabled is 45% opacity, and nothing scales or
// brightens. Row 30 sizes: every control is 32px on a fine pointer and 44px on a coarse one.
const buttonVariants = cva(
  "focus-ring inline-flex items-center justify-center gap-2 whitespace-nowrap text-sm font-medium shrink-0 rounded-none outline-none disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          'border border-border bg-primary text-primary-foreground shadow-[var(--shadow-hard)] hover:bg-background hover:text-primary active:bg-foreground active:text-background',
        primaryOutline:
          'border border-primary bg-transparent text-primary hover:bg-background hover:text-primary active:bg-foreground active:text-background',
        destructive:
          'border border-border bg-destructive text-destructive-foreground shadow-[var(--shadow-hard)] hover:bg-background hover:text-destructive active:bg-foreground active:text-background',
        destructiveOutline:
          'border border-destructive bg-transparent text-destructive hover:bg-background hover:text-destructive active:bg-foreground active:text-background',
        secondary:
          'border border-border bg-secondary text-secondary-foreground hover:bg-background hover:text-primary active:bg-foreground active:text-background',
        ghost:
          'text-foreground hover:bg-background hover:text-primary active:bg-foreground active:text-background',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        sm: 'h-8 gap-1.5 px-3 text-sm coarse:h-11',
        md: 'h-8 px-4 coarse:h-11',
        lg: 'h-8 px-6 text-lg coarse:h-11',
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
  const isEmpty = children === null || children === undefined;
  const composed = asChild && React.isValidElement(children) ? children : undefined;
  return useRender({
    defaultTagName: 'button',
    render: composed,
    props: {
      'data-slot': 'button',
      className: cn(buttonVariants({ variant, size, className })),
      ...(isEmpty && !asChild ? { 'aria-label': 'No action available' } : {}),
      ...props,
      children: composed === undefined ? (isEmpty ? 'No action available' : children) : undefined,
    },
  });
}

export { Button, buttonVariants };
