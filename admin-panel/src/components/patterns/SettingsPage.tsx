import { PageSurface } from '@/components/core/PageSurface';

import { surfaceProps, type SettingsPageProps } from '@/components/patterns/page-types';

/**
 * The settings archetype: a group per scope, each stating what it applies to.
 *
 * The scope line is required, not decorative. A settings page whose groups do not say whether they
 * are global or per-contest cannot be used safely: the reader has to guess what they are changing,
 * and guessing is how a global default gets rewritten by someone who meant one contest.
 */
export function SettingsPage({
  groups,
  children,
  ...slots
}: SettingsPageProps): React.JSX.Element {
  return (
    <PageSurface {...surfaceProps(slots)}>
      <div className="space-y-4">
        {groups.map((group, at) => (
          <section key={at} className="border-[3px] border-[var(--ink)] bg-card">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b-[3px] border-[var(--ink)] px-3 py-2">
              <h3 className="text-lg font-medium text-foreground">{group.title}</h3>
              <p className="text-xs font-normal text-muted-foreground">{group.scope}</p>
            </div>
            <div className="p-3">{group.children}</div>
          </section>
        ))}
        {children}
      </div>
    </PageSurface>
  );
}
