import { PageSurface } from '@/components/core/PageSurface';

import { surfaceProps, type SettingsPageProps } from '@/components/patterns/page-types';

/** Settings archetype: one framed group per scope, each naming what it applies to. */
export function SettingsPage({
  groups,
  children,
  ...slots
}: SettingsPageProps): React.JSX.Element {
  return (
    <PageSurface {...surfaceProps(slots)}>
      <div className="space-y-4">
        {groups.map((group) => (
          <section key={group.id} className="border-[3px] border-[var(--ink)] bg-card">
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
