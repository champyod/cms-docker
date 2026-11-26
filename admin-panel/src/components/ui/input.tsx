import * as React from 'react';

import { cn } from '@/lib/utils';

// An input's base look is written once here, so a core wrapper adds policy, not styling.
const INPUT_SURFACE =
  'flex h-11 w-full rounded-none border-[3px] border-[var(--ink)] bg-transparent px-3 py-2 text-sm transition-[color,box-shadow] outline-none ' +
  'placeholder:text-muted-foreground focus-visible:outline-[length:var(--focus-ring-width)] focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] ' +
  'aria-invalid:border-destructive disabled:cursor-not-allowed disabled:opacity-50';

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<'input'>>(
  ({ className, type, ...props }, ref) => (
    <input ref={ref} type={type} data-slot="input" className={cn(INPUT_SURFACE, className)} {...props} />
  )
);
Input.displayName = 'Input';

export { Input };
