import { redirect } from 'next/navigation';

/** A legacy route that forwards. Renders nothing, so no page declares a surface it does not draw. */
export function RedirectPage({ to }: { readonly to: string }): never {
  redirect(to);
}
