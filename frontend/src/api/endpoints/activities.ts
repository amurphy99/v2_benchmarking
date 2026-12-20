import { request } from "../client";
import type { ActivityDraft, ActivityPreview, ChatActivity, PublishedActivity } from "../models";

/** List published conversation choices without the staff composer's draft content. */
export const listPublishedActivities = () => request<PublishedActivity[]>("/activities/published/");

/** List activity drafts and their publications for the staff composer. */
export const listActivities = () => request<ChatActivity[]>("/activities/");

export const getActivity = (id: number) => request<ChatActivity>(`/activities/${id}/`);

export const createActivity = (draft: ActivityDraft) =>
  request<ChatActivity>("/activities/", { method: "POST", body: JSON.stringify(draft) });

export const updateActivity = (id: number, revision: number, draft: ActivityDraft) =>
  request<ChatActivity>(`/activities/${id}/`, { method: "PUT", body: JSON.stringify({ ...draft, expected_revision: revision }) });

export const previewActivity = (id: number, revision: number) =>
  request<ActivityPreview>(`/activities/${id}/preview/`, { method: "POST", body: JSON.stringify({ expected_revision: revision }) });

export const publishActivity = (id: number, revision: number, sourceRevisions: Record<string, number>) =>
  request<ChatActivity>(`/activities/${id}/publish/`, { method: "POST", body: JSON.stringify({ expected_revision: revision, source_revisions: sourceRevisions }) });

/** Adapt one saved state placement without changing its reusable instructions. */
export const compileActivityState = (id: number, bindingId: number, revision: number) =>
  request<ChatActivity>(`/activities/${id}/states/${bindingId}/compile/`, { method: "POST", body: JSON.stringify({ expected_revision: revision }) });

export const deleteActivity = (id: number, revision: number) =>
  request<void>(`/activities/${id}/`, { method: "DELETE", body: JSON.stringify({ expected_revision: revision }) });
