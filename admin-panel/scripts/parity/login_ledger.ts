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

import { scenarioDate } from './login_ledger_time';
import type {
  BlockEventInput,
  BlockIdentity,
  BlockKind,
  BlockQuery,
  BlockSource,
  SecurityBlock,
} from '../../src/lib/security/block-ledger';

type Ledger = typeof import('@/lib/security/block-ledger');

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
  const parsed = new URL(url);
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('the oracle URL must name PostgreSQL');
  }
  if (parsed.search || parsed.hash) {
    throw new Error('the oracle URL must not carry a query or fragment');
  }
  if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(parsed.hostname)) {
    throw new Error('the oracle URL must use a loopback host');
  }
  const segments = parsed.pathname.split('/').filter((segment) => segment.length > 0);
  if (segments.length !== 1 || !segments[0].includes('test')) {
    throw new Error('the oracle URL must name one disposable database with test in it');
  }
}


type RequiredStringKey = 'op' | 'id' | 'sql' | 'now' | 'startedAt' | 'subject' | 'ip';

function required(step: Step, key: RequiredStringKey): string {
  const value = step[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`the scenario must supply a ${key} string`);
  }
  return value;
}

function requiredDate(step: Step, key: 'startedAt' | 'now'): Date {
  return scenarioDate(required(step, key));
}

function expiry(step: Step): Date | null {
  if (step.expiresAt === undefined || step.expiresAt === null) return null;
  return scenarioDate(step.expiresAt);
}

function requiredAdmin(step: Step): number {
  const value = step.adminId;
  if (
    value === undefined ||
    !Number.isSafeInteger(value) ||
    value < -2147483648 ||
    value > 2147483647
  ) {
    throw new Error('the scenario adminId must be a safe i32 integer');
  }
  return value;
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
  const detail = Object.hasOwn(step, 'detail')
    ? (step.detail === null ? Prisma.JsonNull : step.detail) as Prisma.InputJsonValue
    : undefined;
  const input: BlockEventInput = {
    kind: kind(step.kind, ledger),
    source: source(step.source, ledger),
    ip: step.ip ?? null,
    subject: step.subject ?? null,
    detail,
    startedAt: requiredDate(step, 'startedAt'),
    expiresAt: expiry(step),
  };
  return project(await ledger.recordBlock(input));
}

async function mutation(step: Step, ledger: Ledger, prisma: PrismaClient): Promise<Handled | null> {
  if (step.op === 'record') return { value: await record(step, ledger) };
  if (step.op === 'end') {
    const block = await ledger.endBlock(required(step, 'id'), requiredAdmin(step), requiredDate(step, 'now'));
    return { value: block === null ? null : project(block) };
  }
  if (step.op === 'endActive') {
    return {
      value: await ledger.endActiveBlocks(
        { kind: kind(step.kind, ledger), ip: step.ip ?? null, subject: step.subject ?? null },
        requiredAdmin(step),
        requiredDate(step, 'now'),
      ),
    };
  }
  if (step.op === 'expire') return { value: await ledger.expireStaleBlocks(requiredDate(step, 'now')) };
  if (step.op === 'raw') {
    await prisma.$executeRawUnsafe(required(step, 'sql'));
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
    const found = await ledger.findActiveLoginExemption(required(step, 'subject'), required(step, 'ip'));
    return found === null ? null : project(found);
  }
  if (step.op === 'listExemptions') return (await ledger.listActiveLoginExemptions()).map(project);
  if (step.op === 'count') return ledger.countActiveByKind();
  throw new Error(`unknown scenario operation: ${step.op}`);
}

async function runStep(step: Step, ledger: Ledger, prisma: PrismaClient): Promise<unknown> {
  required(step, 'op');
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
  const ledger = await import('@/lib/security/block-ledger');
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
