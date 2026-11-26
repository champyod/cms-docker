import { redirect } from 'next/navigation';

/**
 * The redirect archetype: a legacy route that forwards and renders no surface of its own.
 *
 * WHY a component rather than a bare `redirect()` call in each page: the archetype gate reads the
 * registry, and a page that declares `redirect` must render something that forwards. One component
 * means the reason can be stated once, and a page cannot declare a redirect while quietly
 * rendering a surface.
 */
export function RedirectPage({ to }: { readonly to: string }): never {
  redirect(to);
}
