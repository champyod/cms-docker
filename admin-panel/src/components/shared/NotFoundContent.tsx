'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { buildRoute } from '@/lib/navigation/routes';

export function NotFoundContent() {
  const pathname = usePathname();
  const locale = pathname?.split('/')[1] || 'en';

  return (
    <div className="min-h-screen flex items-center justify-center p-4 relative overflow-hidden bg-background">
      <div className="text-center space-y-6">
        <div className="space-y-2">
          <p className="select-none text-2xl font-medium text-muted-foreground/30">404</p>
          <h1 className="text-2xl font-medium text-foreground">Page Not Found</h1>
          <p className="text-muted-foreground text-sm max-w-xs mx-auto">
            The page you are looking for does not exist or has been moved.
          </p>
        </div>
        <Link
          href={buildRoute(locale, 'home')}
          className="inline-flex items-center gap-2 rounded-none border border-foreground bg-foreground px-5 py-2.5 text-sm font-medium text-background transition-colors hover:bg-foreground/90"
        >
          Go to Dashboard
        </Link>
      </div>
    </div>
  );
}
