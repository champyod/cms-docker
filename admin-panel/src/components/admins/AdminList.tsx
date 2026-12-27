'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { useSyncedState } from '@/hooks/useSyncedState';
import { useActionFeedback } from '@/hooks/useActionFeedback';
import { Button } from '@/components/core/Button';
import { DataTable, type DataTableColumn } from '@/components/core/DataTable';
import { ShieldAlert, Plus } from 'lucide-react';
import { deleteAdmin, listAdminsAccessSummary, updateAdmin } from '@/lib/api/admins';
import type { AdminAccessSummary, AdminRow } from '@/lib/api/contracts';
import { useConfirm } from '@/hooks/useConfirm';
import { useConfirmationCopy } from '@/hooks/useConfirmationCopy';
import { useDictionary } from '@/hooks/useDictionary';
import { usePublishModuleActions } from '@/components/navigation/ModuleActionSlot';
import { useFormatTimestamp } from '@/components/layout/TimezoneProvider';
import { ACTION_PERMISSIONS, hasEffectivePermission } from '@/lib/permission-engine';
import { type ListSortInput } from '@/lib/list-sorting';
import { EMPTY_TABLE_QUERY, type TableQuery } from '@/lib/table/tableQuery';
import { cn } from '@/lib/utils';
import { AdminModal } from './AdminModal';
import { AdminRowActions } from './AdminRowActions';
import type { AdminCapabilities } from './adminCapabilities';

interface AdminListProps {
  initialAdmins: AdminRow[];
  initialSort?: ListSortInput;
  callerPermissions: string[];
  capabilities: AdminCapabilities;
  actionLabels: { edit: string; delete: string };
}

function queryFromSort(sort?: ListSortInput): TableQuery {
  return {
    ...EMPTY_TABLE_QUERY,
    sort: sort?.key ?? null,
    order: sort?.direction === 'desc' ? 'desc' : 'asc',
  };
}

export function AdminList({
  initialAdmins,
  initialSort,
  callerPermissions,
  capabilities,
  actionLabels,
}: AdminListProps) {
  const [admins] = useSyncedState(initialAdmins);
  const [accessSummary, setAccessSummary] = useState<Record<number, AdminAccessSummary>>({});
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingAdmin, setEditingAdmin] = useState<AdminRow | null>(null);
  const [query, setQuery] = useState<TableQuery>(() => queryFromSort(initialSort));
  const dict = useDictionary();
  const router = useRouter();
  // Why the hook and not window.location.pathname: it hands back the path with the base path stripped.
  const pathname = usePathname();
  const confirm = useConfirm();
  // Why: an admin account outlives every contest, so its sign-in time has no owner contest and
  // reads in the operator's own zone.
  const formatTimestamp = useFormatTimestamp();
  const { destructiveConfirm } = useConfirmationCopy();
  const canUpdate = hasEffectivePermission(new Set(callerPermissions), ACTION_PERMISSIONS.updateAdmin);
  // Why the pair: the Actions column and the row's own click both admit `updateAdmin`'s either
  // entry permission, so a caller holding only `admin:password:update` still reaches the form.
  const canEditRow = canUpdate || hasEffectivePermission(new Set(callerPermissions), ACTION_PERMISSIONS.setAdminPassword);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const result = await listAdminsAccessSummary();
        if (cancelled || !result.success) return;
        const next: Record<number, AdminAccessSummary> = {};
        for (const row of result.data) next[row.adminId] = row;
        setAccessSummary(next);
      } catch (summaryFailure) {
        // Why: badges are supplementary; a failure here must not block the admin table.
        console.error('Failed to load admin access summary', summaryFailure);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [admins]);

  const runAction = useActionFeedback();

  const handleDelete = useCallback(async (id: number) => {
    if (!(await confirm(destructiveConfirm('admin')))) return;
    const result = await runAction(
      { pending: 'Deleting admin...', success: 'Admin deleted', failure: 'Delete failed' },
      () => deleteAdmin(id)
    );
    if (result?.success) router.refresh();
  }, [confirm, destructiveConfirm, router, runAction]);

  const handleToggleEnabled = useCallback(async (admin: { id: number; enabled: boolean }): Promise<void> => {
    await runAction(
      {
        pending: admin.enabled ? 'Disabling admin...' : 'Enabling admin...',
        success: admin.enabled ? 'Admin disabled' : 'Admin enabled',
        failure: 'Failed to update admin',
      },
      () => updateAdmin(admin.id, { enabled: !admin.enabled })
    );
    router.refresh();
  }, [runAction, router]);

  const startEdit = useCallback((admin: AdminRow) => {
    setEditingAdmin(admin);
    setIsModalOpen(true);
  }, []);

  const handleClose = () => {
    setIsModalOpen(false);
    setEditingAdmin(null);
  };

  // Why published from here: the create button opens this panel's one AdminModal, so a copy of
  // it in the header would be a second modal holding its own open state over the same list.
  usePublishModuleActions(
    'administration.admins',
    capabilities.canCreate ? (
      <Button variant="positive" icon={Plus} onClick={() => { setEditingAdmin(null); setIsModalOpen(true); }}>
        {dict.admins.addAdmin}
      </Button>
    ) : null,
  );

  const applyQuery = (next: TableQuery): void => {
    setQuery(next);
    const params = new URLSearchParams(window.location.search);
    if (next.sort !== null) {
      params.set('sort', next.sort);
      params.set('dir', next.order);
    } else {
      params.delete('sort');
      params.delete('dir');
    }
    const search = params.toString();
    router.replace(search.length > 0 ? `?${search}` : pathname);
  };

  const rowActions = useCallback((admin: AdminRow) => (
    <AdminRowActions
      permissionKeys={callerPermissions}
      editLabel={actionLabels.edit}
      deleteLabel={actionLabels.delete}
      onEdit={() => startEdit(admin)}
      onDelete={() => { void handleDelete(admin.id); }}
    />
  ), [actionLabels.delete, actionLabels.edit, callerPermissions, handleDelete, startEdit]);

  const columns = useMemo<DataTableColumn<AdminRow>[]>(() => [
    {
      id: 'name',
      accessorKey: 'name',
      header: 'Name',
      cell: ({ row }) => (
        <div className="flex flex-col">
          <span className="text-sm font-medium text-foreground">{row.original.name}</span>
          <span className="font-mono text-xs text-muted-foreground">#{row.original.id}</span>
        </div>
      ),
    },
    {
      id: 'username',
      accessorKey: 'username',
      header: 'Username',
      cell: ({ row }) => <span className="font-mono text-primary text-sm">{row.original.username}</span>,
    },
    {
      id: 'last_login_at',
      accessorKey: 'last_login_at',
      header: 'Last Login',
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground">
          {row.original.last_login_at ? formatTimestamp(row.original.last_login_at) : '—'}
        </span>
      ),
    },
    {
      id: 'groups',
      header: 'Groups',
      enableSorting: false,
      cell: ({ row }) => {
        const admin = row.original;
        const groupNames = accessSummary[admin.id]?.groupNames ?? [];
        const overrideCount = accessSummary[admin.id]?.overrideCount ?? 0;
        return (
          <div className="flex items-center gap-2 flex-wrap">
            {groupNames.map((groupName) => (
              <span key={groupName} className="px-2 py-1 text-xs bg-info/10 text-info">
                {groupName}
              </span>
            ))}
            {accessSummary[admin.id] && groupNames.length === 0 && (
              <span className="text-xs text-muted-foreground italic">No groups</span>
            )}
            {overrideCount > 0 && (
              <span
                className="inline-flex items-center gap-2 px-2 py-1 text-xs bg-warning/20 text-warning high-contrast:bg-warning high-contrast:text-warning-foreground"
                title={`${overrideCount} per-person override${overrideCount === 1 ? '' : 's'}`}
              >
                <ShieldAlert className="w-3 h-3" />
                {overrideCount}
              </span>
            )}
          </div>
        );
      },
    },
    {
      id: 'enabled',
      accessorKey: 'enabled',
      header: 'Status',
      cell: ({ row }) => {
        const admin = row.original;
        const badge = <span className={cn('px-2 py-1 text-xs', admin.enabled ? 'bg-success/20 text-success high-contrast:bg-success high-contrast:text-success-foreground' : 'bg-destructive/20 text-destructive high-contrast:bg-destructive high-contrast:text-destructive-foreground')}>{admin.enabled ? 'Enabled' : 'Disabled'}</span>;
        if (!canUpdate) return badge;
        return (
          <Button variant="ghost" size="sm" onClick={() => handleToggleEnabled(admin)}>
            {badge}
          </Button>
        );
      },
    },
    {
      id: 'actions',
      header: '',
      enableSorting: false,
      cell: ({ row }) => rowActions(row.original),
    },
  ], [accessSummary, canUpdate, formatTimestamp, handleToggleEnabled, rowActions]);

  return (
    <div className="space-y-6">
      <DataTable
        data={admins}
        columns={columns}
        query={query}
        onQueryChange={applyQuery}
        ariaLabel="Administrators"
        caption="Administrators"
        getRowId={(admin) => String(admin.id)}
        emptyMessage="No administrators found."
        getRowProps={(admin) => ({
          'data-shortcut-row': admin.id,
          className: cn('cursor-pointer transition-colors hover:bg-muted/50'),
          tabIndex: 0,
          onClick: () => { if (canEditRow) startEdit(admin); },
          onKeyDown: (event) => {
            if (event.key === 'Enter' && event.target === event.currentTarget && canEditRow) startEdit(admin);
          },
        })}
        renderNarrowCard={(admin) => {
          const groups = accessSummary[admin.id]?.groupNames ?? [];
          return (
            <div
              className="flex cursor-pointer flex-col gap-1 border border-border bg-card p-3"
              tabIndex={0}
              onClick={() => { if (canEditRow) startEdit(admin); }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && event.target === event.currentTarget && canEditRow) startEdit(admin);
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span data-mobile-identity="" className="text-sm font-medium text-foreground">{admin.name}</span>
                {rowActions(admin)}
              </div>
              <div data-mobile-facts="" className="flex flex-wrap gap-x-2 gap-y-1 text-xs text-muted-foreground">
                <span className="font-mono">@{admin.username}</span>
                <span className="font-mono">#{admin.id}</span>
                <span>{admin.enabled ? 'Enabled' : 'Disabled'}</span>
                <span>{admin.last_login_at ? formatTimestamp(admin.last_login_at) : '—'}</span>
                {groups.map((group) => <span key={group}>{group}</span>)}
              </div>
            </div>
          );
        }}
      />

      <AdminModal
        isOpen={isModalOpen}
        onClose={handleClose}
        initialData={editingAdmin}
        callerPermissions={callerPermissions}
        canRevealPassword={capabilities.canRevealPassword}
        onSuccess={() => router.refresh()}
      />
    </div>
  );
}
