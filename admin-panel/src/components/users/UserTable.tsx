'use client';

import { useMemo } from 'react';
import { Users } from 'lucide-react';

import { EmptyState } from '@/components/core/EmptyState';
import { ResponsiveTable } from '@/components/core/ResponsiveTable';
import { Skeleton } from '@/components/core/Skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/core/Table';
import { ROW_CHECKED_CLASSES } from '@/hooks/shortcut-rows';
import { useDictionary } from '@/hooks/useDictionary';
import { CHECKBOX_CLASS, buildUserColumns, getUserRowProps } from './userColumns';
import type { UserRow, UserTableProps } from './userTableTypes';

export function UserTable({
  users,
  loading,
  selectedIds,
  permissionKeys,
  pageNumber,
  perPage,
  allSelected,
  partlySelected,
  selectAllLabel,
  onToggleAll,
  onToggleOne,
  onOpen,
  sort = null,
  onSortChange,
}: UserTableProps) {
  const dict = useDictionary();

  const rows = useMemo<UserRow[]>(
    () => users.map((user, index) => ({ user, position: (pageNumber - 1) * perPage + index + 1 })),
    [users, pageNumber, perPage],
  );

  const columns = useMemo(
    () => buildUserColumns({ selectedIds, allSelected, partlySelected, selectAllLabel, onToggleAll, onToggleOne }),
    [selectedIds, allSelected, partlySelected, selectAllLabel, onToggleAll, onToggleOne],
  );

  const getRowClassName = (row: UserRow): string | undefined =>
    selectedIds.has(row.user.id) ? ROW_CHECKED_CLASSES.join(' ') : undefined;

  if (loading && users.length === 0) {
    return (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-10">
              <input
                type="checkbox"
                title={selectAllLabel}
                aria-label={selectAllLabel}
                className={CHECKBOX_CLASS}
                checked={allSelected}
                onChange={(event) => onToggleAll(event.target.checked)}
              />
            </TableHead>
            <TableHead>#</TableHead>
            <TableHead>Name</TableHead>
            <TableHead>Username</TableHead>
            <TableHead>Team</TableHead>
            <TableHead>Email</TableHead>
            <TableHead>ID</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Organization</TableHead>
            <TableHead>Country</TableHead>
            <TableHead>Contests</TableHead>
            <TableHead className="text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {[0, 1, 2, 3, 4].map((rowIndex) => (
            <TableRow key={`skeleton-${rowIndex}`}>
              <TableCell colSpan={12}>
                <Skeleton className="h-5 w-full" />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    );
  }

  return (
    <ResponsiveTable
        caption={dict.users.title}
      columns={columns}
      rows={rows}
      getRowKey={(row) => row.user.id}
      getRowProps={(row) => getUserRowProps(row, onOpen)}
      getRowClassName={getRowClassName}

      sort={sort}
      onSortChange={onSortChange}
      emptyState={
        <EmptyState icon={Users} title="No users found." />
      }
    />
  );
}
