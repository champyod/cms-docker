import { loadMonitorTargets } from '@/lib/api/server/monitor';
import { MonitorConfigSectionClient } from './MonitorConfigSectionClient';

export async function MonitorConfigSection(): Promise<React.ReactElement> {
  const enhanced = process.env.MONITOR_ENHANCED === '1';

  if (!enhanced) {
    return (
      <div className="bg-card backdrop-blur-xl border border-border rounded-2xl p-6">
        <h2 className="text-lg font-semibold text-foreground mb-2">Monitor Configuration</h2>
        <p className="text-muted-foreground text-sm">
          Monitor enhancement disabled (set MONITOR_ENHANCED=1 in .env).
        </p>
      </div>
    );
  }

  const targets = await loadMonitorTargets();
  return <MonitorConfigSectionClient initialTargets={targets} />;
}
