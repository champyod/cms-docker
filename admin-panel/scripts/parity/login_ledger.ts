// Contest Management System - http://cms-dev.github.io/
// Copyright © 2026
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as
// published by the Free Software Foundation, either version 3 of the
// License, or (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the GNU Affero General Public License
// along with this program.  If not, see <http://www.gnu.org/licenses/>.

// Replays the shared scenario through the unmodified panel ledger. The only
// substituted dependency is @/lib/prisma: the actor-aware wrapper needs a
// request and next/headers, while parity needs a real unscoped client.

import { readFileSync } from 'node:fs';

import { Prisma, PrismaClient } from '@prisma/client';
import { mock } from 'bun:test';
import type {
  BlockIdentity,
  BlockKind,
  BlockQuery,
  BlockSource,
  SecurityBlock,
} from '../../src/lib/security/block-ledger';

interface Step {
  op: string;
  kind?: string;
  source?: string;
  ip?: string | null;
  subject?: string | null;
  detail?: Prisma.InputJsonValue;
  startedAt?: string;
  expiresAt?: string | null;
  id?: string;
  adminId?: number;
  now?: string;
  limit?: number;
  active?: boolean;
  sql?: string;
}
interface Ledger {
  recordBlock(input: BlockEventInput): Promise<SecurityBlock>;
  endBlock(id: string, adminId: number, now: Date): Promise<SecurityBlock | null>;
  endActiveBlocks(identity: BlockIdentity, adminId: number, now: Date): Promise<number>;
  listBlocks(query?: BlockQuery): Promise<SecurityBlock[]>;
  findActiveLoginExemption(subject: string, ip: string): Promise<SecurityBlock | null>;
  listActiveLoginExemptions(): Promise<SecurityBlock[]>;
  expireStaleBlocks(now: Date): Promise<number>;
  countActiveByKind(): Promise<Readonly<Record<BlockKind, number>>>;
  isBlockKind(value: string): value is BlockKind;
  isBlockSource(value: string): value is BlockSource;
}
interface BlockEventInput {
  kind: BlockKind;
  source: BlockSource;
  ip?: string | null;
  subject?: string | null;
  detail?: Prisma.InputJsonValue;
  startedAt?: Date;
  expiresAt?: Date | null;
}
interface Projected {
  id: string;
  kind: string;
  source: string;
  ip: string | null;
  subject: string | null;
  detail: unknown;
  startedAt: string;
  expiresAt: string | null;
  active: boolean;
}

function substitutePrisma(client: PrismaClient): void {
  mock.module('@/lib/prisma', () => ({ prisma: client }));
}

function requireUrl(): void {
  const url = process.env.CMS_LEDGER_PARITY_URL;
  if (!url) {
    throw new Error('CMS_LEDGER_PARITY_URL is required; no default URL is used');
  }
  const name = new URL(url).pathname.slice(1);
  if (!name.includes('test')) {
    throw new Error('the oracle URL must name a disposable database with test in it');
  }
}

function project(block: SecurityBlock): Projected {
  return {
    id: block.id,
    kind: block.kind,
    source: block.source,
    ip: block.ip,
    subject: block.subject,
    detail: block.detail ?? null,
    startedAt: block.startedAt.toISOString(),
    expiresAt: block.expiresAt === null ? null : block.expiresAt.toISOString(),
    active: block.active,
  };
}

interface Handled {
  value: unknown;
}

async function record(step: Step, ledger: Ledger): Promise<unknown> {
  const input: BlockEventInput = {
    kind: kind(step.kind, ledger),
    source: source(step.source, ledger),
    ip: step.ip ?? null,
    subject: step.subject ?? null,
    startedAt: new Date(step.startedAt ?? ''),
    expiresAt: step.expiresAt === undefined ? null : step.expiresAt === null ? null : new Date(step.expiresAt),
  };
  if (Object.hasOwn(step, 'detail')) {
    input.detail = (step.detail === null ? Prisma.JsonNull : step.detail) as Prisma.InputJsonValue;
  }
  return project(await ledger.recordBlock(input));
}

async function mutation(step: Step, ledger: Ledger, prisma: PrismaClient): Promise<Handled | null> {
  if (step.op === 'record') return { value: await record(step, ledger) };
  if (step.op === 'end') {
    const block = await ledger.endBlock(step.id ?? '', step.adminId ?? 0, new Date(step.now ?? ''));
    return { value: block === null ? null : project(block) };
  }
  if (step.op === 'endActive') {
    return {
      value: await ledger.endActiveBlocks(
        { kind: kind(step.kind, ledger), ip: step.ip ?? null, subject: step.subject ?? null },
        step.adminId ?? 0,
        new Date(step.now ?? ''),
      ),
    };
  }
  if (step.op === 'expire') return { value: await ledger.expireStaleBlocks(new Date(step.now ?? '')) };
  if (step.op === 'raw') {
    await prisma.$executeRawUnsafe(step.sql ?? '');
    return { value: null };
  }
  return null;
}

async function query(step: Step, ledger: Ledger): Promise<unknown> {
  if (step.op === 'list') {
    const blockQuery: BlockQuery = {
      kind: step.kind === undefined ? undefined : kind(step.kind, ledger),
      active: step.active,
      limit: step.limit,
    };
    return (await ledger.listBlocks(blockQuery)).map(project);
  }
  if (step.op === 'findExemption') {
    const found = await ledger.findActiveLoginExemption(step.subject ?? '', step.ip ?? '');
    return found === null ? null : project(found);
  }
  if (step.op === 'listExemptions') return (await ledger.listActiveLoginExemptions()).map(project);
  if (step.op === 'count') return ledger.countActiveByKind();
  throw new Error(`unknown scenario operation: ${step.op}`);
}

async function runStep(step: Step, ledger: Ledger, prisma: PrismaClient): Promise<unknown> {
  const handled = await mutation(step, ledger, prisma);
  return handled === null ? query(step, ledger) : handled.value;
}

function kind(value: string | undefined, ledger: Ledger): BlockKind {
  if (value === undefined || !ledger.isBlockKind(value)) {
    throw new Error('the scenario names an unknown block kind');
  }
  return value;
}

function source(value: string | undefined, ledger: Ledger): BlockSource {
  if (value === undefined || !ledger.isBlockSource(value)) {
    throw new Error('the scenario names an unknown block source');
  }
  return value;
}

async function main(): Promise<void> {
  requireUrl();
  const scenarioPath = process.argv[2];
  if (!scenarioPath) {
    throw new Error('a scenario path is required');
  }
  const scenario = JSON.parse(readFileSync(scenarioPath, 'utf8')) as { steps: Step[] };
  const prisma = new PrismaClient({
    datasources: { db: { url: process.env.CMS_LEDGER_PARITY_URL } },
  });
  substitutePrisma(prisma);
  const ledger = (await import('@/lib/security/block-ledger')) as unknown as Ledger;
  const steps: Array<{ op: string; result: unknown }> = [];
  try {
    for (const step of scenario.steps) {
      try {
        steps.push({ op: step.op, result: await runStep(step, ledger, prisma) });
      } catch (error) {
        steps.push({ op: step.op, result: { error: (error as Error).message } });
      }
    }
  } finally {
    await prisma.$disconnect();
  }
  process.stdout.write(JSON.stringify({ steps }));
}

await main();
