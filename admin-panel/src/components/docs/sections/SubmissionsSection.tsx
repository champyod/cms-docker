'use client';

import { Activity, Flag } from 'lucide-react';
import { Card } from '@/components/core/Card';

export function SubmissionsSection(): React.JSX.Element {
  // Why the two notes are not tinted: they explain how evaluation works, which is reference text,
  // not a state. A reader who sees green and amber here learns that colour is decoration, and the
  // one place it does mean something stops being read.
  return (
    <section id="submissions" className="scroll-mt-24 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-3 text-2xl font-medium text-foreground">
          <Activity className="h-6 w-6 text-muted-foreground" aria-hidden />
          Submissions
        </h2>
      </div>
      <Card className="p-6">
        <p className="mb-6 text-foreground">
          View centralized submission logs. Filter by contest, task, or user to monitor judge
          performance.
        </p>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-2 rounded-none border border-border bg-secondary p-4">
            <h4 className="flex items-center gap-2 text-sm font-medium text-secondary-foreground">
              <Activity className="h-4 w-4" aria-hidden />
              Automatic Evaluation
            </h4>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Every submission undergoes compilation, execution, and comparison.
            </p>
          </div>
          <div className="space-y-2 rounded-none border border-border bg-secondary p-4">
            <h4 className="flex items-center gap-2 text-sm font-medium text-secondary-foreground">
              <Flag className="h-4 w-4" aria-hidden />
              Result Invalidation
            </h4>
            <p className="text-xs leading-relaxed text-muted-foreground">
              If you update testcases or scoring rules, invalidate existing results to force
              reevaluation.
            </p>
          </div>
        </div>
      </Card>
    </section>
  );
}
