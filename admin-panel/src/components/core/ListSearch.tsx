'use client';

import { useCallback, useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/core/Button';
import { Search } from 'lucide-react';

/** Long enough to finish a word, short enough that the list does not feel stale. */
const SEARCH_DEBOUNCE_MS = 300;

/** URL-driven search for a paged list: the server pages it, so the query must reach the server. */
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
    const timer = setTimeout(() => submit(value), SEARCH_DEBOUNCE_MS);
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
