import {
  announcementCreateRequestSchema,
  announcementsResponseSchema,
  announcementWriteResponseSchema,
  questionReplyRequestSchema,
  questionsResponseSchema,
  questionWriteResponseSchema,
  type AnnouncementRow,
  type QuestionResolutionKind,
  type QuestionRow,
} from '@/lib/api/contracts';
import { callApi, firstIssueMessage, type EndpointSimpleResult } from '@/lib/api/endpoint';

export async function getAnnouncements(contestId: number): Promise<AnnouncementRow[]> {
  const outcome = await callApi('/api/announcements', {
    schema: announcementsResponseSchema,
    query: { contestId },
  });
  if (!outcome.ok) throw new Error(outcome.error);
  return outcome.value.announcements;
}

export async function createAnnouncement(
  contestId: number,
  data: { subject: string; text: string },
): Promise<EndpointSimpleResult> {
  const parsed = announcementCreateRequestSchema.safeParse({ contestId, ...data });
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi('/api/announcements', {
    method: 'POST',
    body: parsed.data,
    schema: announcementWriteResponseSchema,
  });
  return outcome.ok ? { success: true } : { success: false, error: outcome.error };
}

export async function deleteAnnouncement(announcementId: number): Promise<EndpointSimpleResult> {
  const outcome = await callApi(`/api/announcements/${announcementId}`, {
    method: 'DELETE',
    schema: announcementWriteResponseSchema,
  });
  return outcome.ok ? { success: true } : { success: false, error: outcome.error };
}

export async function getQuestions(contestId: number): Promise<QuestionRow[]> {
  const outcome = await callApi('/api/questions', {
    schema: questionsResponseSchema,
    query: { contestId },
  });
  if (!outcome.ok) throw new Error(outcome.error);
  return outcome.value.questions;
}

export async function replyToQuestion(
  questionId: number,
  data: { reply_subject: string; reply_text: string; resolution_kind?: QuestionResolutionKind },
): Promise<EndpointSimpleResult> {
  const parsed = questionReplyRequestSchema.safeParse(data);
  if (!parsed.success) return { success: false, error: firstIssueMessage(parsed.error) };
  const outcome = await callApi(`/api/questions/${questionId}/reply`, {
    method: 'POST',
    body: parsed.data,
    schema: questionWriteResponseSchema,
  });
  return outcome.ok ? { success: true } : { success: false, error: outcome.error };
}

export async function ignoreQuestion(questionId: number): Promise<EndpointSimpleResult> {
  const outcome = await callApi(`/api/questions/${questionId}/ignore`, {
    method: 'POST',
    schema: questionWriteResponseSchema,
  });
  return outcome.ok ? { success: true } : { success: false, error: outcome.error };
}

export async function unignoreQuestion(questionId: number): Promise<EndpointSimpleResult> {
  const outcome = await callApi(`/api/questions/${questionId}/unignore`, {
    method: 'POST',
    schema: questionWriteResponseSchema,
  });
  return outcome.ok ? { success: true } : { success: false, error: outcome.error };
}
