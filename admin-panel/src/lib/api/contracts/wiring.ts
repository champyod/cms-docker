import { z } from 'zod';

export const serviceRoleSchema = z.enum([
  'ContestWebServer',
  'EvaluationService',
  'ProxyService',
  'RankingWebServer',
  'Worker',
  'Checker',
  'ScoringService',
  'ResourceService',
  'LogService',
]);

export const serviceInputSchema = z.object({
  id: z.number().int().optional(),
  name: z.string(),
  role: serviceRoleSchema,
  shard: z.number().int(),
  host: z.string(),
  http_port: z.number().int().nullable(),
  rpc_port: z.number().int().nullable(),
  db_profile: z.string(),
  contest_id: z.number().int().nullable(),
  enabled: z.boolean(),
  image: z.string(),
  pull_policy: z.string(),
});

export type ServiceInput = z.infer<typeof serviceInputSchema>;

export const serviceRecordSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  role: z.string(),
  shard: z.number().int(),
  host: z.string(),
  http_port: z.number().int().nullable(),
  rpc_port: z.number().int().nullable(),
  db_profile: z.string(),
  contest_id: z.number().int().nullable(),
  enabled: z.boolean(),
  image: z.string(),
  pull_policy: z.string(),
});

export type ServiceRecord = z.infer<typeof serviceRecordSchema>;

export const wiringInputSchema = z.object({
  id: z.number().int().optional(),
  from_service_id: z.number().int(),
  to_service_id: z.number().int(),
  relation: z.string(),
  enabled: z.boolean(),
});

export type WiringInput = z.infer<typeof wiringInputSchema>;

export const wiringRecordSchema = z.object({
  id: z.number().int(),
  from_service_id: z.number().int(),
  to_service_id: z.number().int(),
  relation: z.string(),
  enabled: z.boolean(),
});

export type WiringRecord = z.infer<typeof wiringRecordSchema>;

export const exposureInputSchema = z.object({
  id: z.number().int().optional(),
  service_id: z.number().int(),
  hostname: z.string(),
  path: z.string(),
  tls: z.boolean(),
  tailnet: z.string().nullable(),
});

export type ExposureInput = z.infer<typeof exposureInputSchema>;

export const exposureRecordSchema = z.object({
  id: z.number().int(),
  service_id: z.number().int(),
  hostname: z.string(),
  path: z.string(),
  tls: z.boolean(),
  tailnet: z.string().nullable(),
});

export type ExposureRecord = z.infer<typeof exposureRecordSchema>;

export const registryViewSchema = z.object({
  services: z.array(serviceRecordSchema),
  wirings: z.array(wiringRecordSchema),
  exposures: z.array(exposureRecordSchema),
});

export const registryResponseSchema = z.object({
  success: z.literal(true),
  registry: registryViewSchema,
  frontVhosts: z.array(z.string()),
});

export const writeResponseSchema = z.object({
  success: z.literal(true),
});

export const renderModeSchema = z.enum(['nginx', 'serve', 'location']);

export const registryArtifactSchema = z.object({
  mode: renderModeSchema,
  node: z.string().nullable(),
  content: z.string(),
});

export type RegistryArtifact = z.infer<typeof registryArtifactSchema>;

export const previewResponseSchema = z.object({
  success: z.literal(true),
  artifacts: z.array(registryArtifactSchema),
});

export const exposureApplyOutcomeSchema = z.enum([
  'applied',
  'refused-validation',
  'refused-nginx',
  'refused',
]);

export type ExposureApplyOutcome = z.infer<typeof exposureApplyOutcomeSchema>;

export const exposureApplyResultSchema = z.object({
  success: z.boolean(),
  outcome: exposureApplyOutcomeSchema,
  changed: z.array(z.string()).optional(),
  error: z.string().optional(),
});

export type ExposureApplyResult = z.infer<typeof exposureApplyResultSchema>;

export const exposureApplyResponseSchema = z.object({
  success: z.literal(true),
  result: exposureApplyResultSchema,
});

export interface WriteResult {
  success: boolean;
  error?: string;
}

export type PreviewResult =
  | { success: true; artifacts: RegistryArtifact[] }
  | { success: false; error: string };
