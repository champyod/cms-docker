'use client';

import { Input } from '@/components/core/Input';

export const SELECT_SURFACE =
  'h-11 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] disabled:opacity-60';

interface CommitTextProps {
  readonly label: string;
  readonly value: string;
  readonly onCommit: (value: string) => void;
  readonly disabled: boolean;
}

export function CommitTextField({ label, value, onCommit, disabled }: CommitTextProps): React.JSX.Element {
  return (
    <Input
      key={`${label}:${value}`}
      label={label}
      defaultValue={value}
      disabled={disabled}
      onBlur={(event): void => {
        if (event.currentTarget.value !== value) onCommit(event.currentTarget.value);
      }}
    />
  );
}

interface CommitNumberProps {
  readonly label: string;
  readonly value: number | null;
  readonly nullable?: boolean;
  readonly onCommit: (value: number | null) => void;
  readonly disabled: boolean;
}

export function CommitNumberField({ label, value, nullable = false, onCommit, disabled }: CommitNumberProps): React.JSX.Element {
  const shown = value === null ? '' : String(value);
  return (
    <Input
      key={`${label}:${shown}`}
      label={label}
      type="number"
      defaultValue={shown}
      disabled={disabled}
      onBlur={(event): void => {
        const raw = event.currentTarget.value.trim();
        if (raw === shown) return;
        if (raw === '') {
          if (nullable) onCommit(null);
          return;
        }
        const parsed = Number.parseInt(raw, 10);
        if (Number.isInteger(parsed)) onCommit(parsed);
      }}
    />
  );
}

interface CommitSelectProps {
  readonly label: string;
  readonly value: string;
  readonly onCommit: (value: string) => void;
  readonly disabled: boolean;
  readonly options: readonly { readonly value: string; readonly label: string }[];
}

export function CommitSelectField({ label, value, onCommit, disabled, options }: CommitSelectProps): React.JSX.Element {
  return (
    <label className="flex flex-col gap-2">
      <span className="ml-1 text-sm font-medium text-foreground">{label}</span>
      <select
        className={SELECT_SURFACE}
        value={value}
        disabled={disabled}
        onChange={(event): void => onCommit(event.currentTarget.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
    </label>
  );
}

interface CommitCheckboxProps {
  readonly label: string;
  readonly checked: boolean;
  readonly onCommit: (checked: boolean) => void;
  readonly disabled: boolean;
}

export function CommitCheckbox({ label, checked, onCommit, disabled }: CommitCheckboxProps): React.JSX.Element {
  return (
    <label className="flex items-center gap-2 text-sm text-foreground">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event): void => onCommit(event.currentTarget.checked)}
      />
      {label}
    </label>
  );
}
