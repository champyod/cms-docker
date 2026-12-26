import { z } from 'zod';

export const contestListRowSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  is_active: z.boolean(),
  start: z.string(),
  stop: z.string(),
  timezone: z.string().nullable(),
  _count: z
    .object({
      contest_tasks: z.number().int(),
      participations: z.number().int(),
    })
    .optional(),
});

export type ContestListRow = z.infer<typeof contestListRowSchema>;

export const contestListResponseSchema = z.object({
  success: z.literal(true),
  contests: z.array(contestListRowSchema),
  totalPages: z.number().int(),
  total: z.number().int().optional(),
});

export const contestListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().default(''),
  sort: z.string().optional(),
  dir: z.enum(['asc', 'desc']).optional(),
});

const nullableInstant = z.string().nullable();
const permissionKeys = z.array(z.string());

export const contestDetailSummarySchema = z.object({
  id: z.number().int(),
  name: z.string(),
  description: z.string(),
  is_active: z.boolean(),
  start: nullableInstant,
  stop: nullableInstant,
  analysis_start: nullableInstant,
  analysis_stop: nullableInstant,
  timezone: z.string().nullable(),
  permissionKeys,
});

export const contestDetailSummaryResponseSchema = contestDetailSummarySchema.extend({
  success: z.literal(true),
});

export type ContestDetailSummary = z.infer<typeof contestDetailSummarySchema>;

export const contestOverviewResponseSchema = z.object({
  success: z.literal(true),
  contest: contestDetailSummarySchema,
  permissionKeys,
});

export type ContestOverviewData = Omit<z.infer<typeof contestOverviewResponseSchema>, 'success'>;

export const contestTaskRowSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  title: z.string(),
  num: z.number().int().nullable(),
});

export const contestTasksDataSchema = z.object({
  contestId: z.number().int(),
  tasks: z.array(contestTaskRowSchema),
  availableTasks: z.array(contestTaskRowSchema),
  permissionKeys,
});

export const contestTasksResponseSchema = contestTasksDataSchema.extend({
  success: z.literal(true),
});

export type ContestTasksData = Omit<z.infer<typeof contestTasksResponseSchema>, 'success'>;

export const contestParticipantRowSchema = z.object({
  id: z.number().int(),
  user_id: z.number().int(),
  hidden: z.boolean(),
  unrestricted: z.boolean(),
  user: z
    .object({
      username: z.string(),
      first_name: z.string(),
      last_name: z.string(),
    })
    .nullable(),
  team: z.object({ code: z.string() }).nullable(),
});

export const contestParticipantsDataSchema = z.object({
  contestId: z.number().int(),
  participations: z.array(contestParticipantRowSchema),
  availableUsers: z.array(
    z.object({
      id: z.number().int(),
      username: z.string(),
      first_name: z.string(),
      last_name: z.string(),
    }),
  ),
  teams: z.array(
    z.object({
      id: z.number().int(),
      code: z.string(),
      name: z.string(),
    }),
  ),
  permissionKeys,
});

export const contestParticipantsResponseSchema = contestParticipantsDataSchema.extend({
  success: z.literal(true),
});

export type ContestParticipantsData = Omit<z.infer<typeof contestParticipantsResponseSchema>, 'success'>;

export const contestRosterStateSchema = z.enum(['inherited', 'registerable', 'blocked']);

export const contestRosterRowSchema = z.object({
  teamId: z.number().int(),
  code: z.string(),
  name: z.string(),
  registerable: z.boolean(),
  teamDefault: z.boolean(),
  state: contestRosterStateSchema,
});

export const contestRosterDataSchema = z.object({
  contestId: z.number().int(),
  roster: z.array(contestRosterRowSchema),
  permissionKeys,
});

export const contestRosterResponseSchema = contestRosterDataSchema.extend({
  success: z.literal(true),
});

export const contestSettingsFieldsSchema = z.object({
  name: z.string(),
  description: z.string(),
  timezone: z.string().nullable(),
  allow_questions: z.boolean(),
  allow_user_tests: z.boolean(),
  submissions_download_allowed: z.boolean(),
  allow_password_authentication: z.boolean(),
  allow_registration: z.boolean(),
  analysis_enabled: z.boolean(),
  token_mode: z.string(),
  score_precision: z.number().int(),
  start: nullableInstant,
  stop: nullableInstant,
  analysis_start: nullableInstant,
  analysis_stop: nullableInstant,
});

export const contestSettingsDataSchema = z.object({
  contestId: z.number().int(),
  fields: contestSettingsFieldsSchema,
  permissionKeys,
});

export type ContestSettingsFields = z.infer<typeof contestSettingsFieldsSchema>;
export type ContestSettingsData = Omit<z.infer<typeof contestSettingsDataSchema>, 'success'>;

export const contestSettingsResponseSchema = contestSettingsDataSchema.extend({
  success: z.literal(true),
});

export const contestCountdownDataSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  start: nullableInstant,
  stop: nullableInstant,
  analysis_start: nullableInstant,
  analysis_stop: nullableInstant,
  timezone: z.string().nullable(),
});

export const contestCountdownResponseSchema = contestCountdownDataSchema.extend({
  success: z.literal(true),
});

export type ContestCountdownData = Omit<z.infer<typeof contestCountdownResponseSchema>, 'success'>;

export const contestEditFieldsSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  description: z.string(),
  start: z.string(),
  stop: z.string(),
  timezone: z.string().nullable(),
  allowed_localizations: z.array(z.string()),
  languages: z.array(z.string()),
  submissions_download_allowed: z.boolean(),
  allow_questions: z.boolean(),
  allow_user_tests: z.boolean(),
  allow_unofficial_submission_before_analysis_mode: z.boolean(),
  block_hidden_participations: z.boolean(),
  allow_password_authentication: z.boolean(),
  allow_registration: z.boolean(),
  ip_restriction: z.boolean(),
  ip_autologin: z.boolean(),
  token_mode: z.string(),
  token_max_number: z.number().int().nullable(),
  token_min_interval: z.string().nullable(),
  token_gen_initial: z.number().int(),
  token_gen_number: z.number().int(),
  token_gen_interval: z.string().nullable(),
  token_gen_max: z.number().int().nullable(),
  max_submission_number: z.number().int().nullable(),
  max_user_test_number: z.number().int().nullable(),
  min_submission_interval: z.string().nullable(),
  min_user_test_interval: z.string().nullable(),
  queue_fairness_penalty_seconds: z.number().int().nullable(),
  evaluation_throttle_delay_s: z.number().int(),
  evaluation_throttle_window_s: z.number().int(),
  evaluation_throttle_max: z.number().int(),
  evaluation_final_open: z.boolean(),
  evaluation_final_open_at: nullableInstant,
  score_precision: z.number().int(),
  analysis_enabled: z.boolean(),
  analysis_start: nullableInstant,
  analysis_stop: nullableInstant,
});

export const contestEditDataSchema = z.object({
  contest: contestEditFieldsSchema,
  permissionKeys,
});

export const contestEditResponseSchema = z.object({
  success: z.literal(true),
  contest: contestEditFieldsSchema,
  permissionKeys,
});

export type ContestRosterRow = z.infer<typeof contestRosterRowSchema>;
export type ContestRosterState = z.infer<typeof contestRosterStateSchema>;

export const contestWriteResponseSchema = z.object({
  success: z.literal(true),
});

const dateInput = z.preprocess(
  (value) => (value instanceof Date ? value.toISOString() : value),
  z.string().nullable().optional(),
);

export interface ContestSettingsUpdateInput {
  name?: string;
  description?: string;
  timezone?: string;
  allow_questions?: boolean;
  allow_user_tests?: boolean;
  submissions_download_allowed?: boolean;
  allow_password_authentication?: boolean;
  allow_registration?: boolean;
  analysis_enabled?: boolean;
  token_mode?: string;
  score_precision?: number;
  start?: string | Date;
  stop?: string | Date;
  analysis_start?: string | Date | null;
  analysis_stop?: string | Date | null;
}

export const contestSettingsUpdateSchema = z.object({
  name: z.string().optional(),
  description: z.string().optional(),
  timezone: z.string().optional(),
  allow_questions: z.boolean().optional(),
  allow_user_tests: z.boolean().optional(),
  submissions_download_allowed: z.boolean().optional(),
  allow_password_authentication: z.boolean().optional(),
  allow_registration: z.boolean().optional(),
  analysis_enabled: z.boolean().optional(),
  token_mode: z.string().optional(),
  score_precision: z.number().int().optional(),
  start: dateInput,
  stop: dateInput,
  analysis_start: dateInput,
  analysis_stop: dateInput,
});

export type ContestSettingsUpdate = z.infer<typeof contestSettingsUpdateSchema>;

export const contestParticipantAddRequestSchema = z.object({
  userId: z.number().int(),
});

export const contestTaskAddRequestSchema = z.object({
  taskId: z.number().int(),
});

export const contestTasksBatchRequestSchema = z.object({
  action: z.enum(['attach', 'detach']),
  taskIds: z.array(z.number().int()),
});

export const contestTasksBatchResponseSchema = z.object({
  success: z.literal(true),
  changed: z.number().int(),
});

export const contestTeamRosterRequestSchema = z.object({
  teamId: z.number().int(),
});

export const contestTeamRegisterableRequestSchema = z.object({
  registerable: z.boolean(),
});

export const contestParticipantTeamRequestSchema = z.object({
  teamId: z.number().int(),
  hidden: z.boolean().optional(),
  unrestricted: z.boolean().optional(),
});

export const contestParticipantTeamResponseSchema = z.object({
  success: z.literal(true),
  added: z.number().int().optional(),
});

export const contestAvailableRowSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  is_active: z.boolean(),
});

export const contestAvailableResponseSchema = z.object({
  success: z.literal(true),
  contests: z.array(contestAvailableRowSchema),
});

export const bindingMatchSchema = z.enum(['declared-shard', 'consensus']);

export const contestBindingSchema = z.object({
  source: z.enum(['registry', 'deployment']),
  contestId: z.number().int().nullable(),
  matchedBy: bindingMatchSchema.nullable(),
});

export type ContestBinding = z.infer<typeof contestBindingSchema>;

export const contestBindingResponseSchema = z.object({
  success: z.literal(true),
  binding: contestBindingSchema,
});

export const shardContestBindingSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  role: z.string(),
  shard: z.number().int(),
  contestId: z.number().int(),
});

export type ShardContestBinding = z.infer<typeof shardContestBindingSchema>;

export const shardContestBindingsResponseSchema = z.object({
  success: z.literal(true),
  bindings: z.array(shardContestBindingSchema),
});

export const rotateContestAccountsRequestSchema = z.object({
  userIds: z.array(z.number().int()),
  teamId: z.number().int().nullable(),
  reason: z.string(),
});

export const rotateContestAccountsResponseSchema = z.object({
  success: z.literal(true),
  rotated: z.number().int(),
  assigned: z.number().int(),
});
