import { ChevronDown } from 'lucide-react';

import { LABEL_CLASSES } from '@/components/core/fieldStyles';
import { cn } from '@/lib/utils';

export interface FormFieldRenderProps {
  readonly id: string;
  readonly 'aria-invalid'?: true;
  readonly 'aria-describedby'?: string;
}

export interface FormFieldProps {
  readonly id: string;
  readonly label: string;
  readonly hint?: string;
  readonly error?: string;
  readonly required?: boolean;
  readonly children: (props: FormFieldRenderProps) => React.ReactNode;
}

// Why the control is a render prop rather than a wrapped element: a select, a
// textarea, and a composed control each need the same association triple, and
// wrapping any one of them would force the other two through it.
function describedBy(id: string, hint: string | undefined, error: string | undefined): string | undefined {
  const ids = [hint === undefined ? null : `${id}-hint`, error === undefined ? null : `${id}-error`].filter(
    (entry): entry is string => entry !== null,
  );
  return ids.length > 0 ? ids.join(' ') : undefined;
}

function controlProps(id: string, hint: string | undefined, error: string | undefined): FormFieldRenderProps {
  const description = describedBy(id, hint, error);
  if (error !== undefined) return { id, 'aria-invalid': true, 'aria-describedby': description };
  return description === undefined ? { id } : { id, 'aria-describedby': description };
}

export function FormField({ id, label, hint, error, required, children }: FormFieldProps): React.JSX.Element {
  return (
    <div className="w-full space-y-1.5">
      {label.length > 0 && (
        /* Why the canonical class and not a local one: topic 4 gives each step one job, and a field label is
           the label step (10.2px, uppercase). FormField drew it at the meta step in sentence case, so the panel
           carried three label styles: this one, RestrictedField's, and fieldStyles'. They are one now. */
        <label htmlFor={id} className={cn('ml-1', LABEL_CLASSES)}>
          {label}
          {required === true && (
            <span aria-hidden="true" className="text-destructive">
              *
            </span>
          )}
        </label>
      )}
      {children(controlProps(id, hint, error))}
      {hint !== undefined && (
        <p id={`${id}-hint`} className="ml-1 text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      {error !== undefined && (
        <p id={`${id}-error`} role="alert" className="ml-1 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

const FIELD_CLASSES =
  'w-full rounded-none border border-input bg-transparent px-3 py-2 text-sm shadow-xs transition-[color,box-shadow] outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:outline-[length:var(--focus-ring-width)] focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] aria-invalid:border-destructive aria-invalid:ring-destructive/20';

export interface SelectFieldProps extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'id'> {
  readonly id: string;
  readonly label?: string;
  readonly hint?: string;
  readonly error?: string;
}

export function SelectField({ id, label, hint, error, required, className, ...props }: SelectFieldProps): React.JSX.Element {
  return (
    <FormField id={id} label={label ?? ''} hint={hint} error={error} required={required}>
      {(render) => (
        <div className="relative">
          <select
            {...render}
            {...props}
            className={cn(
              FIELD_CLASSES,
              'cursor-pointer appearance-none pr-9 disabled:cursor-not-allowed disabled:opacity-45 dark:[color-scheme:dark]',
              className
            )}
          />
          <ChevronDown aria-hidden className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        </div>
      )}
    </FormField>
  );
}

export interface TextareaFieldProps
  extends Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'> {
  readonly id: string;
  readonly label?: string;
  readonly hint?: string;
  readonly error?: string;
}

export function TextareaField({
  id,
  label,
  hint,
  error,
  className,
  ...props
}: TextareaFieldProps): React.JSX.Element {
  return (
    <FormField id={id} label={label ?? ''} hint={hint} error={error}>
      {(render) => <textarea {...render} {...props} className={cn(FIELD_CLASSES, className)} />}
    </FormField>
  );
}
