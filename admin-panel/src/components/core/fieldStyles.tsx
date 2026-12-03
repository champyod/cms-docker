'use client';

import { cn } from '@/lib/utils';

export const LABEL_CLASSES = 'text-xs font-bold uppercase tracking-widest text-muted-foreground';

// Why the disabled pair is here: topic 8 decided a disabled control sits at 45 per cent, and this shared field
// surface was the one place that did not carry it, so a field a reader could not edit looked editable (a render on
// 2026-12-03 showed the disabled input identical to the live one).
export const FIELD_BASE =
  'w-full rounded-none border border-input bg-transparent px-3 py-2 text-sm shadow-xs transition-[color,box-shadow] outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:outline-[length:var(--focus-ring-width)] focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] aria-invalid:border-destructive aria-invalid:ring-destructive/20 disabled:cursor-not-allowed disabled:opacity-45';

export const FIELD_ERROR = 'border-destructive focus-visible:ring-destructive/20';

export function fieldClasses(hasError: boolean): string {
  return cn(FIELD_BASE, hasError && FIELD_ERROR);
}

export function ErrorText({ errors, field }: { errors: Map<string, string>; field: string }) {
  if (!errors.has(field)) return null;
  return <p className="text-xs text-destructive">{errors.get(field)}</p>;
}
