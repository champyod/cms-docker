'use client';

import { useMemo } from 'react';
import { Plus, Send, Trash2 } from 'lucide-react';
import { Button } from '@/components/core/Button';
import { useFormatTimestamp } from '@/components/layout/TimezoneProvider';
import { ACTION_PERMISSIONS, hasEffectivePermission } from '@/lib/permission-engine';

export interface AnnouncementRow {
  id: number;
  subject: string;
  text: string;
  timestamp: string | Date;
  admins?: { username: string } | null;
}

interface Props {
  announcements: AnnouncementRow[];
  showForm: boolean;
  subject: string;
  text: string;
  permissionKeys: readonly string[];
  onShowForm: (v: boolean) => void;
  onSubject: (v: string) => void;
  onText: (v: string) => void;
  onCreate: () => void;
  onDelete: (id: number) => void;
}

const FIELD_CLASSES = 'w-full rounded-none border border-input bg-transparent px-3 py-2 text-sm shadow-xs transition-[color,box-shadow] outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-[length:var(--focus-ring-width)] focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] focus-visible:ring-ring/50';

export function AnnouncementsPanel({ announcements, showForm, subject, text, permissionKeys, onShowForm, onSubject, onText, onCreate, onDelete }: Props): React.JSX.Element {
  // Why the contest zone: an announcement times the contest's own schedule, so it reads in the
  // contest's wall clock rather than whichever zone the announcing staff member sits in.
  const formatTime = useFormatTimestamp();
  const effective = useMemo(() => new Set(permissionKeys), [permissionKeys]);
  const canPublish = hasEffectivePermission(effective, ACTION_PERMISSIONS.createAnnouncement);
  const canDelete = hasEffectivePermission(effective, ACTION_PERMISSIONS.deleteAnnouncement);
  return (
    <div className="space-y-4">
      {canPublish && <Button variant="positiveOutline" size="sm" icon={Plus} onClick={() => onShowForm(true)}>New Announcement</Button>}
      {canPublish && showForm && (
        <div className="space-y-3 rounded-none bg-muted/30 p-4">
          <input type="text" value={subject} onChange={(e) => onSubject(e.target.value)} placeholder="Subject" className={FIELD_CLASSES} />
          <textarea value={text} onChange={(e) => onText(e.target.value)} placeholder="Message content..." rows={3} className={FIELD_CLASSES} />
          <div className="flex gap-2">
            <Button variant="positive" size="sm" icon={Send} tooltip="Send announcement" onClick={onCreate} />
            <Button variant="secondary" size="sm" onClick={() => onShowForm(false)}>Cancel</Button>
          </div>
        </div>
      )}
      {announcements.length === 0 ? <p className="text-sm text-muted-foreground">No announcements yet.</p> : (
        <div className="space-y-2">
          {announcements.map((ann) => (
            <div key={ann.id} className="rounded-none bg-muted/30 p-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-medium text-foreground">{ann.subject}</div>
                  <div className="mt-1 text-sm text-muted-foreground">{ann.text}</div>
                  <div className="mt-2 text-xs text-muted-foreground">{formatTime(ann.timestamp)} by {ann.admins?.username || 'System'}</div>
                </div>
                {canDelete && <Button variant="ghost" iconOnly icon={Trash2} tooltip="Delete" aria-label={`Delete announcement ${ann.subject}`} onClick={() => onDelete(ann.id)} className="shrink-0 rounded-none hover:text-destructive" />}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
