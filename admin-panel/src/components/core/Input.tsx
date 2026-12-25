'use client';

import React from 'react';
import { Field } from '@base-ui/react/field';

import { INPUT_SURFACE } from '@/components/ui/input';
import { cn } from '@/lib/utils';

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  icon?: React.ReactNode;
}

// Why the class is here and not the surface: the icon indent is field policy,
// the field styling itself comes from the adapter.
const ICON_INDENT = 'pl-10';

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, label, error, icon, required, ...props }, ref) => {
    return (
      <Field.Root invalid={error !== undefined} className="space-y-1.5 w-full">
        {label && (
          <Field.Label className="text-sm font-medium text-foreground ml-1">
            {label}
            {required && <span className="text-destructive ml-0.5" aria-hidden="true">*</span>}
          </Field.Label>
        )}
        <div className="relative">
          {icon && (
            <div className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">
              {icon}
            </div>
          )}
          <Field.Control
            ref={ref}
            required={required}
            data-slot="input"
            className={cn(INPUT_SURFACE, icon && ICON_INDENT, className)}
            {...props}
          />
        </div>
        {error !== undefined && (
          <Field.Error match className="text-xs text-destructive ml-1" role="alert">
            {error}
          </Field.Error>
        )}
      </Field.Root>
    );
  }
);

Input.displayName = "Input";
