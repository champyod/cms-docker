'use client';

import { useCallback, useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/core/Button';
import { Search } from 'lucide-react';

/**
 * Search for a URL-driven list.
 *
 * WHY the URL and not local state: the server pages the list, so the query has to reach it. Keeping
 * the search in the address bar also means the view a reader is looking at is the view they can
 * send to a colleague, and a refresh returns to the same filtered set instead of resetting to page
 * one of everything — which is exactly what happened while the search box was absent.
 *
 * Typing is debounced, one request per pause rather than one per keystroke.
 */
export function ListSearch({
  label,
  placeholder,
  initial,
}: {
  readonly label: string;
  readonly placeholder: string;
  readonly initial: string;
}): React.JSX.Element {
  const [value, setValue] = useState(initial);
  const router = useRouter();
  const pathname = usePathname();

  const submit = useCallback(
    (next: string) => {
      const params = new URLSearchParams(globalThis.location.search);
      const trimmed = next.trim();
      if (trimmed.length > 0) params.set('search', trimmed);
      else params.delete('search');
      // A new search is a new list: staying on page 4 of the old one would show nothing.
      params.delete('page');
      const query = params.toString();
      router.replace(query.length > 0 ? `${pathname}?${query}` : pathname);
    },
    [pathname, router],
  );

  useEffect(() => {
    if (value === initial) return;
    const timer = setTimeout(() => submit(value), 300);
    return () => clearTimeout(timer);
  }, [value, initial, submit]);

  return (
    <form
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        submit(value);
      }}
      className="flex min-w-0 items-center gap-2"
    >
      <label className="sr-only" htmlFor="list-search">
        {label}
      </label>
      <div className="relative min-w-0">
        <Search aria-hidden className="pointer-events-none absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          id="list-search"
          type="search"
          value={value}
          placeholder={placeholder}
          onChange={(event) => setValue(event.target.value)}
          className="w-64 pl-8"
        />
      </div>
      {initial.length > 0 && (
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            setValue('');
            submit('');
          }}
        >
          {label}
        </Button>
      )}
    </form>
  );
}
