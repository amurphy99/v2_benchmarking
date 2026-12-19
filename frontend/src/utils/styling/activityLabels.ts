import type { CompilationStatus } from "@/api/models";

/** Describe authoring progress without exposing queue or revision terminology. */
export const compilationStatusLabels: Record<CompilationStatus, string> = {
  not_requested: "Goals not generated",
  queued: "Waiting to generate goals",
  running: "Generating goals…",
  ready: "Goals ready to review",
  failed: "Goal generation failed",
  superseded: "Goals need updating",
};

/** Indicate unpublished changes while keeping source revision numbers out of the UI. */
export function publicationStatus(row: { revision: number; published_revision: number }): string {
  return !row.published_revision ? "Draft" : row.revision === row.published_revision ? "Published" : "Unpublished changes";
}
