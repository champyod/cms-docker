'use client';

import { useState, useEffect } from 'react';
import { Dialog } from '@/components/core/Dialog';
import { ModalFooter } from '@/components/core/ModalFooter';
import { Button } from '@/components/core/Button';
import { InlineAlert } from '@/components/core/InlineAlert';
import { cn } from '@/lib/utils';
import { RotateCcw } from 'lucide-react';
import { updateContainerConfig, resetRestartCount, getContainerConfig } from '@/app/actions/containerConfig';
import { getDiscordWebhookStatus } from '@/lib/discord-notifier';
import { toast } from 'sonner';
import { ContainerAutoRestartSection } from './ContainerAutoRestartSection';
import { ContainerDiscordSection } from './ContainerDiscordSection';

interface ContainerSettingsModalProps {
  containerId: string;
  containerName: string;
  config: {
    autoRestart: boolean;
    maxRestarts: number;
    currentRestarts: number;
    discordNotifications: boolean;
  };
  onClose: () => void;
  onUpdate: () => void;
}

export function ContainerSettingsModal({
  containerId,
  containerName,
  config,
  onClose,
  onUpdate
}: ContainerSettingsModalProps) {
  const [autoRestart, setAutoRestart] = useState(config.autoRestart);
  const [maxRestarts, setMaxRestarts] = useState(config.maxRestarts);
  const [discordNotifications, setDiscordNotifications] = useState(config.discordNotifications ?? true);
  const [saving, setSaving] = useState(false);
  const [isDiscordConfigured, setIsDiscordConfigured] = useState<boolean | null>(null);

  useEffect(() => {
    getDiscordWebhookStatus().then((status) => setIsDiscordConfigured(status.configured)).catch(() => setIsDiscordConfigured(false));
  }, []);

  // Why the server read on open: the stream snapshot this modal also receives can be a poll old,
  // and an operator about to change a restart policy edits the values the server holds. Opening the
  // settings is a human read of that config, so it is the one that belongs on the audit trail —
  // the stream that carries the same values on every tick is not.
  useEffect(() => {
    let active = true;
    getContainerConfig()
      .then((fresh) => {
        if (!active) return;
        const entry = fresh[containerId];
        // No entry means the container has never been configured; the snapshot's defaults stand.
        if (!entry) return;
        setAutoRestart(entry.autoRestart);
        setMaxRestarts(entry.maxRestarts);
        setDiscordNotifications(entry.discordNotifications ?? true);
      })
      .catch(() => {
        // The snapshot already rendered the values, so a read that could not run leaves them as they are.
      });
    return (): void => { active = false; };
  }, [containerId]);

  // Why the server read on open: the stream snapshot this modal also receives can be a poll old,
  // and an operator about to change a restart policy edits the values the server holds. Opening the
  // settings is a human read of that config, so it is the one that belongs on the audit trail —
  // the stream that carries the same values on every tick is not.
  useEffect(() => {
    let active = true;
    getContainerConfig()
      .then((fresh) => {
        if (!active) return;
        const entry = fresh[containerId];
        // No entry means the container has never been configured; the snapshot's defaults stand.
        if (!entry) return;
        setAutoRestart(entry.autoRestart);
        setMaxRestarts(entry.maxRestarts);
        setDiscordNotifications(entry.discordNotifications ?? true);
      })
      .catch(() => {
        // The snapshot already rendered the values, so a read that could not run leaves them as they are.
      });
    return (): void => { active = false; };
  }, [containerId]);

  const handleSave = async () => {
    setSaving(true);
    const res = await updateContainerConfig(containerId, {
      autoRestart,
      maxRestarts,
      discordNotifications,
    });

    if (res.success) {
      toast.success('Success', { description: 'Container settings updated' });
      if (isDiscordConfigured === false && discordNotifications) {
        toast.warning('Discord not configured', { description: 'Webhook is empty, notifications will be skipped until configured.' });
      }
      onUpdate();
      onClose();
    } else {
      toast.error('Error', { description: res.error });
    }
    setSaving(false);
  };

  const handleReset = async () => {
    const res = await resetRestartCount(containerId);
    if (res.success) {
      toast.success('Success', { description: 'Restart count reset to 0' });
      onUpdate();
      onClose();
    } else {
      toast.error('Error', { description: res.error });
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => { if (!open) onClose(); }}
      title="Container Settings"
      description={containerName}
      className="max-w-lg"
      footer={
        <ModalFooter
          className="flex-col gap-2 sm:flex-row"
          cancelLabel="Cancel"
          confirmLabel={saving ? 'Saving...' : 'Save Settings'}
          onCancel={onClose}
          onConfirm={handleSave}
          confirmDisabled={saving}
          leadingAction={
            <Button variant="secondary" onClick={handleReset}>
              <RotateCcw className="w-4 h-4 mr-2" />
              Reset Restart Count
            </Button>
          }
        />
      }
    >
      <div className="space-y-6">
        <ContainerAutoRestartSection
          autoRestart={autoRestart}
          onToggle={() => setAutoRestart(!autoRestart)}
        />
        <div className="space-y-3">
          <label className="text-sm font-bold text-foreground flex items-center gap-2">
            <RotateCcw className="w-4 h-4 text-muted-foreground" />
            Maximum Restart Attempts
          </label>
          <p className="text-xs text-muted-foreground">
            Container will stop auto-restarting after this many failed attempts
          </p>
          <input
            type="number"
            min="1"
            max="20"
            value={maxRestarts}
            onChange={(e) => setMaxRestarts(parseInt(e.target.value) || 5)}
            className="w-full bg-background/80 border border-border rounded-none px-4 py-2 text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          />
          <p className="text-xs text-muted-foreground">
            Recommended: 5 attempts. Range: 1-20.
          </p>
        </div>
        <ContainerDiscordSection
          discordNotifications={discordNotifications}
          isDiscordConfigured={isDiscordConfigured}
          onToggle={() => setDiscordNotifications(!discordNotifications)}
        />
        <div className="bg-muted/40 border border-border rounded-none p-4 space-y-2">
          <div className="text-xs font-bold text-muted-foreground">CURRENT STATUS</div>
          <div className="flex items-center justify-between">
            <span className="text-sm text-muted-foreground">Auto-Restart</span>
            <span className={cn('text-sm font-bold', config.autoRestart ? 'text-success' : 'text-muted-foreground')}>
              {config.autoRestart ? 'ENABLED' : 'DISABLED'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-sm text-muted-foreground">Restart Count</span>
            <span className={cn('text-sm font-bold', config.currentRestarts >= config.maxRestarts ? 'text-destructive' : 'text-primary')}>
              {config.currentRestarts} / {config.maxRestarts}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-sm text-muted-foreground">Discord Alerts</span>
            <span className={cn('text-sm font-bold', config.discordNotifications ? 'text-info' : 'text-muted-foreground')}>
              {config.discordNotifications ? 'ENABLED' : 'DISABLED'}
            </span>
          </div>
          {config.currentRestarts >= config.maxRestarts && (
            <InlineAlert tone="destructive" density="compact" className="rounded-none p-2 mt-2">
              Restart limit reached! Container will not auto-restart until count is reset.
            </InlineAlert>
          )}
        </div>
      </div>
    </Dialog>
  );
}
