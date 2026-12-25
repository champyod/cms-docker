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

export const contestOverviewResponseSchema = z.object({
  success: z.literal(true),
  contest: contestDetailSummarySchema,
  permissionKeys,
});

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
