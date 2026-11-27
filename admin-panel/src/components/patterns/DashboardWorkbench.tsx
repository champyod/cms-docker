import type { ReactNode } from 'react';

export interface DashboardWorkbenchProps {
  readonly primary: ReactNode;
  readonly attention?: ReactNode;
  readonly system?: ReactNode;
}

/** The rail stays beside the chart so work and urgency are visible together; narrow screens stack. */
export function DashboardWorkbench({
  primary,
  attention,
  system,
}: DashboardWorkbenchProps): React.JSX.Element {
  return (
    <div className="space-y-4">
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(280px,1fr)]">
        <div>{primary}</div>
        {attention !== undefined && <div>{attention}</div>}
      </div>
      {system}
    </div>
  );
}
