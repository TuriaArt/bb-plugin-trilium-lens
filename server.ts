import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { createTriliumClient, DEFAULT_TRILIUM_BASE_URL } from "./lib/etapi.js";
import { rpcContract } from "./lib/rpc-contract.js";
import { S } from "./lib/strings.js";

export { rpcContract };

const CHANGED_CHANNEL = "trilium-lens-changed";

export default async function plugin(bb: BbPluginApi) {
  const client = createTriliumClient({
    baseUrl: DEFAULT_TRILIUM_BASE_URL,
    logger: {
      info: (msg) => bb.log.info(msg),
      warn: (msg) => bb.log.warn(msg),
    },
  });

  bb.log.info("Trilium Lens loaded");

  bb.rpc.register(rpcContract, {
    trilium_status: async () => client.status(),

    trilium_search: async (input) => client.search(input),

    trilium_recent: async (input) => client.recent(input),

    trilium_note_detail: async ({ noteId }) => client.noteDetail(noteId),

    trilium_topics: async (input) => client.topics(input),

    trilium_project_labels: async (input) => client.projectLabels(Boolean(input?.refresh)),

    trilium_branches: async (input) => client.branches(Boolean(input?.refresh)),

    trilium_capture: async (input) => {
      const result = await client.capture(input);
      if (result.ok) {
        bb.realtime.publish(CHANGED_CHANNEL, {
          action: "capture",
          noteId: result.data.noteId,
          at: Date.now(),
        });
      }
      return result;
    },

    trilium_ask_agent: async ({ noteId, question }) => {
      const detail = await client.noteDetail(noteId);
      if (!detail.ok) {
        return { ok: false as const, error: detail.error };
      }

      const { note, relations, contentPreview } = detail.data;
      const askText = (question || S.defaultAgentQuestion).trim();
      const labelsLine = note.labels.length
        ? note.labels.map((l) => (l.value ? `#${l.name}=${l.value}` : `#${l.name}`)).join(" ")
        : "нет";
      const relsLine = relations.length
        ? relations.map((r) => `${r.name} -> ${r.targetTitle || r.targetNoteId}`).join("; ")
        : "нет";

      const prompt = [
        askText,
        "",
        `Заметка Trilium: **${note.title}** (id: \`${note.id}\`)`,
        note.parentPath.length ? `Путь: ${note.parentPath.join(" / ")}` : "",
        `Метки: ${labelsLine}`,
        `Связи: ${relsLine}`,
        "",
        "Содержимое (предпросмотр, очищено):",
        contentPreview || "(пусто)",
      ]
        .filter((line) => line !== undefined)
        .join("\n");

      try {
        const projects = await bb.sdk.projects.list({ includePersonal: true });
        const targetProject =
          projects.find((p) => p.id !== "proj_personal") ??
          projects[0];

        if (!targetProject) {
          return {
            ok: false as const,
            error: { code: "INTERNAL" as const, message: S.errAgentSpawn },
          };
        }

        const thread = await bb.sdk.threads.spawn({
          projectId: targetProject.id,
          environment: { type: "project-default" },
          title: `Trilium: ${note.title}`.slice(0, 72),
          prompt,
          pluginMetadata: { triliumNoteId: note.id },
        });

        bb.log.info(`trilium_ask_agent spawned thread for noteId=${note.id}`);
        return {
          ok: true as const,
          data: {
            summaryRu: "",
            threadId: thread.id,
          },
        };
      } catch {
        bb.log.warn(`trilium_ask_agent failed for noteId=${note.id}`);
        return {
          ok: false as const,
          error: { code: "INTERNAL" as const, message: S.errAgentSpawn },
        };
      }
    },
  });
}
