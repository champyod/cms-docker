'use client';

import { ReactNode } from 'react';
import { Button } from '@/components/core/Button';

interface TableToolbarProps {
  searchText: string;
  onSearchTextChange: (value: string) => void;
  onSearchSubmit: () => void;
  searchPlaceholder?: string;
  rightContent?: ReactNode;
}

export function TableToolbar({
  searchText,
  onSearchTextChange,
  onSearchSubmit,
  searchPlaceholder = 'Search...',
  rightContent,
}: TableToolbarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-none border border-border bg-muted/40 p-3">
      <form
        className="flex flex-1 items-center gap-2 sm:flex-none"
        onSubmit={(event) => {
          event.preventDefault();
          onSearchSubmit();
        }}
      >
        <input
          type="text"
          value={searchText}
          onChange={(event) => onSearchTextChange(event.target.value)}
          placeholder={searchPlaceholder}
          aria-label={searchPlaceholder}
          title="Search"
          className="h-11 min-w-0 flex-1 sm:w-72 sm:flex-none max-w-3xl rounded-none border border-input bg-transparent px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground outline-none transition-[color,box-shadow] focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:outline-[length:var(--focus-ring-width)] focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
        />
        <Button variant="ghost" type="submit">Search</Button>
      </form>

      {rightContent}
    </div>
  );
}
