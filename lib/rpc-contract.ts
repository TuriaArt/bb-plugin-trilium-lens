import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";
import {
  askAgentInputSchema,
  askAgentOutputSchema,
  branchOptionSchema,
  captureInputSchema,
  noteRelationSchema,
  rpcResultSchema,
  searchQuerySchema,
  searchResultSchema,
  topicSchema,
  triliumNoteSchema,
} from "./types.js";

export const rpcContract = defineRpcContract({
  trilium_status: {
    input: z.object({}).nullable().optional(),
    output: rpcResultSchema(
      z.object({
        connected: z.boolean(),
        baseUrl: z.string(),
        triliumVersion: z.string().optional(),
        checkedAt: z.string(),
      }),
    ),
  },
  trilium_search: {
    input: searchQuerySchema,
    output: rpcResultSchema(searchResultSchema),
  },
  trilium_recent: {
    input: z.object({
      limit: z.number().int().min(1).max(50).default(20),
      includePreview: z.boolean().optional(),
      project: z.string().trim().max(120).optional(),
      ancestorNoteId: z.string().trim().max(64).optional(),
    }).optional(),
    output: rpcResultSchema(searchResultSchema),
  },
  trilium_note_detail: {
    input: z.object({ noteId: z.string().trim().min(1).max(64) }),
    output: rpcResultSchema(
      z.object({
        note: triliumNoteSchema,
        relations: z.array(noteRelationSchema),
        contentPreview: z.string(),
        truncated: z.boolean(),
      }),
    ),
  },
  trilium_topics: {
    input: z.object({
      refresh: z.boolean().optional(),
      project: z.string().trim().max(120).optional(),
      ancestorNoteId: z.string().trim().max(64).optional(),
    }).optional(),
    output: rpcResultSchema(
      z.object({
        topics: z.array(topicSchema),
        generatedAt: z.string(),
        cached: z.boolean(),
      }),
    ),
  },
  trilium_project_labels: {
    input: z.object({ refresh: z.boolean().optional() }).optional(),
    output: rpcResultSchema(
      z.object({
        labels: z.array(topicSchema),
      }),
    ),
  },
  trilium_branches: {
    input: z.object({ refresh: z.boolean().optional() }).optional(),
    output: rpcResultSchema(
      z.object({
        branches: z.array(branchOptionSchema),
      }),
    ),
  },
  trilium_capture: {
    input: captureInputSchema,
    output: rpcResultSchema(
      z.object({
        noteId: z.string(),
        title: z.string(),
        url: z.string(),
      }),
    ),
  },
  trilium_ask_agent: {
    input: askAgentInputSchema,
    output: rpcResultSchema(askAgentOutputSchema),
  },
  trilium_open_desktop: {
    input: z.object({ noteId: z.string().trim().min(1).max(64) }),
    output: rpcResultSchema(
      z.object({
        method: z.enum(["activated", "launched", "clipboard_only"]),
        noteUrl: z.string(),
      }),
    ),
  },
  trilium_open_browser: {
    input: z.object({ noteId: z.string().trim().min(1).max(64) }),
    output: rpcResultSchema(
      z.object({
        opened: z.boolean(),
        noteUrl: z.string(),
      }),
    ),
  },
});
