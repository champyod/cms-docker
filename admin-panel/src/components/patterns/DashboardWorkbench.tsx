import type { ReactNode } from 'react';

export interface DashboardWorkbenchProps {
  readonly primary: ReactNode;
  /** A second measurable series; when given, the column stretches so it leaves no void. */
  readonly secondary?: ReactNode;
  readonly attention?: ReactNode;
  readonly system?: ReactNode;
}

/**
 * The rail stays beside the work so both are visible without scrolling past context.
 *
 * The left column stretches to the rail's height and shares it between the series, so an extra
 * series fills the space the rail occupies instead of leaving a void beneath a short chart.
 */
export function DashboardWorkbench({
  primary,
  secondary,
  attention,
  system,
}: DashboardWorkbenchProps): React.JSX.Element {
  return (
    <div className="space-y-5">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(280px,1fr)] lg:items-stretch">
        <div className={secondary === undefined ? 'space-y-4' : 'grid min-h-0 grid-rows-2 gap-4'}>
          {primary}
          {secondary !== undefined && <div className="min-h-0">{secondary}</div>}
        </div>
        {attention !== undefined && <div>{attention}</div>}
      </div>
      {system}
    </div>
  );
}
