import { z } from 'zod';

export const patchingSourceSchema = z.enum(['diun', 'rootfs', 'osv', 'dast']);
export const patchingSeveritySchema = z.enum(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'UNKNOWN']);
export const reachabilitySchema = z.enum(['reachable', 'unreachable', 'unknown']);

export const waiverStateSchema = z.union([
  z.object({ status: z.literal('none') }),
  z.object({ status: z.literal('active'), reviewBy: z.string() }),
  z.object({ status: z.literal('expired'), reviewBy: z.string() }),
]);

export const patchingFindingSchema = z.object({
  id: z.number().int(),
  source: patchingSourceSchema,
  key: z.string(),
  kind: z.string(),
  severity: patchingSeveritySchema.nullable(),
  subject: z.string(),
  installed: z.string().nullable(),
  available: z.string().nullable(),
  title: z.string().nullable(),
  url: z.string().nullable(),
  host: z.string().nullable(),
  firstSeen: z.string(),
  lastSeen: z.string(),
  reachability: reachabilitySchema,
  waiver: waiverStateSchema,
});

export const patchingWaiverSchema = z.object({
  id: z.number().int(),
  source: z.string(),
  match: z.string(),
  reason: z.string(),
  reviewBy: z.string(),
  createdAt: z.string(),
  createdBy: z.number().int(),
  createdByName: z.string().nullable(),
  endedAt: z.string().nullable(),
  expired: z.boolean(),
});

export const patchingGroupSchema = z.object({
  source: patchingSourceSchema,
  findings: z.array(patchingFindingSchema),
});

export const patchingCardsSchema = z.object({
  staleImages: z.number().int(),
  unresolvedCves: z.number().int(),
  expiredWaivers: z.number().int(),
  hostOsUpdates: z.number().int(),
});

export const patchingQuerySchema = z.object({
  page: z.number().int(),
  source: z.union([z.literal('all'), patchingSourceSchema]),
  severity: z.union([z.literal('all'), patchingSeveritySchema]),
  reachability: z.union([z.literal('all'), reachabilitySchema]),
  flip: z.enum(['all', 'waived']),
  sort: z.enum(['lastSeen', 'firstSeen', 'subject', 'host', 'source']),
  direction: z.enum(['asc', 'desc']),
});

export const patchingPageInfoSchema = z.object({
  query: patchingQuerySchema,
  pageSize: z.number().int(),
  total: z.number().int(),
  pageCount: z.number().int(),
});

export const patchingListStateSchema = z.object({
  groups: z.array(patchingGroupSchema),
  waivers: z.array(patchingWaiverSchema),
  cards: patchingCardsSchema,
  page: patchingPageInfoSchema,
  waivedReachable: z.number().int(),
});

export const patchingListResponseSchema = patchingListStateSchema.extend({
  success: z.literal(true),
});

export const signalToneSchema = z.enum(['act', 'unevaluable', 'watch', 'clear']);
export const signalFactKindSchema = z.enum([
  'waiver-expired',
  'waiver-flip',
  'finding-critical',
  'staleness',
]);
export const stalenessChannelSchema = z.enum(['backup', 'offsite']);
export const stalenessStateSchema = z.enum(['current', 'stale', 'unknown']);

export const signalFactSchema = z.object({
  key: z.string(),
  kind: signalFactKindSchema,
  detail: z.string(),
  since: z.string().nullable(),
});

export const stalenessReadingSchema = z.object({
  channel: stalenessChannelSchema,
  state: stalenessStateSchema,
  ageSeconds: z.number().int().nullable(),
  observedAtSeconds: z.number().int().nullable(),
  detail: z.string().nullable(),
});

export const signalCountsSchema = z.object({
  openFindings: z.number().int(),
  unwaivedCritical: z.number().int(),
  unwaivedHigh: z.number().int(),
  expiredWaivers: z.number().int(),
  expiringWaivers: z.number().int(),
  agedFindings: z.number().int(),
  staleImages: z.number().int(),
  staleSources: z.number().int(),
  unevaluable: z.number().int(),
});

export const signalLeadSchema = z.object({
  label: z.string(),
  detail: z.string(),
  since: z.string().nullable(),
  ageDays: z.number().int().nullable(),
});

export const signalRiderCountsSchema = z.object({
  unwaivedHigh: z.number().int(),
  aged: z.number().int(),
  staleImages: z.number().int(),
  expiringWaivers: z.number().int(),
});

export const securityDigestSchema = z.object({
  tone: signalToneSchema,
  counts: signalCountsSchema,
  worst: signalLeadSchema.nullable(),
  oldest: signalLeadSchema.nullable(),
  triggers: z.array(signalFactSchema),
  triggerCount: z.number().int(),
  riderCounts: signalRiderCountsSchema,
  staleness: z.array(stalenessReadingSchema),
});

export const patchingSnapshotSchema = z.object({
  waivers: z.array(patchingWaiverSchema),
  cards: patchingCardsSchema,
  signal: securityDigestSchema,
});

export const patchingSnapshotResponseSchema = patchingSnapshotSchema.extend({
  success: z.literal(true),
});

export const bulkWaiveCountsSchema = z.object({
  candidates: z.number().int(),
  alreadyWaived: z.number().int(),
  refusedReachable: z.number().int(),
  refusedUnknown: z.number().int(),
  findingsWaived: z.number().int(),
  planned: z.number().int(),
  waived: z.number().int(),
});

export const bulkWaivePlanEntrySchema = z.object({
  match: z.string(),
  reason: z.string(),
  findings: z.array(z.string()),
});

export const bulkWaiveRefusalSchema = z.object({
  key: z.string(),
  cve: z.string(),
  host: z.string().nullable(),
  verdict: z.enum(['reachable', 'unknown']),
  own: reachabilitySchema,
});

export const bulkWaiveInputSchema = z.object({
  reviewBy: z.string(),
  dryRun: z.boolean().optional(),
  expectedWaivers: z.number().int().optional(),
});

export type BulkWaiveInput = z.infer<typeof bulkWaiveInputSchema>;

export const bulkWaiveResultSchema = z.object({
  success: z.boolean(),
  error: z.string().optional(),
  dryRun: z.boolean(),
  reviewBy: z.string(),
  counts: bulkWaiveCountsSchema,
  plan: z.array(bulkWaivePlanEntrySchema),
  refusals: z.array(bulkWaiveRefusalSchema),
  waiverIds: z.array(z.number().int()),
  failures: z.array(z.string()),
});

export type BulkWaiveResult = z.infer<typeof bulkWaiveResultSchema>;

export const bulkWaiveResponseSchema = z.object({
  success: z.literal(true),
  result: bulkWaiveResultSchema,
});

export const waiverInputSchema = z.object({
  source: z.string(),
  match: z.string(),
  reason: z.string(),
  reviewBy: z.string(),
});

export const waiverWriteResponseSchema = z.object({
  success: z.literal(true),
  id: z.number().int().optional(),
});

export const waiverEndRequestSchema = z.object({
  reason: z.string(),
});

export const waiverEndResponseSchema = z.object({
  success: z.literal(true),
});

export type PatchingListState = z.infer<typeof patchingListStateSchema>;
export type PatchingSnapshot = z.infer<typeof patchingSnapshotSchema>;
