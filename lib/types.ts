import { z } from "zod";

export const noteLabelSchema = z.object({
  name: z.string(),
  value: z.string(),
});

export type NoteLabel = z.infer<typeof noteLabelSchema>;

export const noteRelationSchema = z.object({
  name: z.string(),
  targetNoteId: z.string(),
  targetTitle: z.string(),
});

export type NoteRelation = z.infer<typeof noteRelationSchema>;

/**
 * Представление заметки Trilium (см. data-model.md -> TriliumNote).
 * Инвариант: `isProtected === true` никогда не покидает бэкенд.
 */
export const triliumNoteSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  type: z.string(),
  mime: z.string(),
  parentPath: z.array(z.string()),
  labels: z.array(noteLabelSchema),
  relations: z.array(noteRelationSchema),
  preview: z.string(),
  dateModified: z.string(),
  isProtected: z.boolean(),
});

export type TriliumNote = z.infer<typeof triliumNoteSchema>;

/**
 * Тема из метки #topic (см. data-model.md -> Topic).
 */
export const topicSchema = z.object({
  value: z.string().min(1),
  count: z.number().int().min(1),
  selected: z.boolean().optional(),
});

export type Topic = z.infer<typeof topicSchema>;

/**
 * Параметры поиска (см. data-model.md -> SearchQuery).
 */
export const topicModeSchema = z.enum(["or", "and"]);
export type TopicMode = z.infer<typeof topicModeSchema>;

export const feedViewModeSchema = z.enum(["compact", "medium", "expanded"]);
export type FeedViewMode = z.infer<typeof feedViewModeSchema>;

export const layoutModeSchema = z.enum(["list", "cols2", "grid"]);
export type LayoutMode = z.infer<typeof layoutModeSchema>;

export const searchQuerySchema = z.object({
  text: z.string().default(""),
  topics: z.array(z.string().min(1)).max(5).default([]),
  topicMode: topicModeSchema.default("or"),
  includePreview: z.boolean().optional(),
  project: z.string().trim().max(120).optional(),
  ancestorNoteId: z.string().trim().max(64).optional(),
  limit: z.number().int().min(1).max(50).default(50),
  offset: z.number().int().min(0).default(0),
});

export type SearchQuery = z.infer<typeof searchQuerySchema>;

export const projectBindingSchema = z.object({
  scopeMode: z.enum(["project", "all"]).default("project"),
  projectLabel: z.string().trim().max(120).default(""),
  ancestorNoteId: z.string().trim().max(64).default(""),
});

export type ProjectBinding = z.infer<typeof projectBindingSchema>;

export const rpcErrorCodeSchema = z.enum([
  "VALIDATION",
  "TRILIUM_UNAVAILABLE",
  "PROTECTED_NOTE",
  "NOT_FOUND",
  "INTERNAL",
]);

export type RpcErrorCode = z.infer<typeof rpcErrorCodeSchema>;

export const rpcErrorSchema = z.object({
  code: rpcErrorCodeSchema,
  message: z.string(),
});

export type RpcError = z.infer<typeof rpcErrorSchema>;

export const searchResultSchema = z.object({
  items: z.array(triliumNoteSchema),
  hasMore: z.boolean(),
  tookMs: z.number(),
});

export type SearchResult = z.infer<typeof searchResultSchema>;

/**
 * Черновик быстрого захвата (см. data-model.md -> CaptureDraft).
 */
export const captureLabelSchema = z.object({
  name: z.string().trim().min(1).max(64),
  value: z.string().trim().max(200),
});

export const captureInputSchema = z.object({
  text: z.string().trim().min(1).max(10_000),
  parentNoteId: z.string().trim().min(1).max(64),
  labels: z.array(captureLabelSchema).max(10).optional(),
});

export type CaptureInput = z.infer<typeof captureInputSchema>;

export type CaptureStatus = "idle" | "saving" | "saved" | "error";

export const branchOptionSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  parentPath: z.array(z.string()),
  type: z.string(),
});

export type BranchOption = z.infer<typeof branchOptionSchema>;

/**
 * Запрос/ответ агента (см. data-model.md -> AgentRequest / AgentAnswer).
 */
export const askAgentInputSchema = z.object({
  noteId: z.string().trim().min(1).max(64),
  question: z.string().trim().min(1).max(1000).optional(),
  mode: z.enum(["new", "active"]).default("new"),
  projectId: z.string().trim().max(64).optional(),
  threadId: z.string().trim().max(64).optional(),
});

export type AskAgentInput = z.infer<typeof askAgentInputSchema>;

export const askAgentOutputSchema = z.object({
  summaryRu: z.string(),
  threadId: z.string().nullable(),
});

export type AskAgentOutput = z.infer<typeof askAgentOutputSchema>;

export type WidgetConnectionState = "connecting" | "ready" | "trilium_unavailable";

export function rpcResultSchema<T extends z.ZodTypeAny>(dataSchema: T) {
  return z.discriminatedUnion("ok", [
    z.object({ ok: z.literal(true), data: dataSchema }),
    z.object({ ok: z.literal(false), error: rpcErrorSchema }),
  ]);
}

export type RpcResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: RpcError };
