import { execFile } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { buildNoteUrl, createTriliumClient, DEFAULT_TRILIUM_BASE_URL } from "./lib/etapi.js";
import { rpcContract } from "./lib/rpc-contract.js";
import { S } from "./lib/strings.js";

export { rpcContract };

const CHANGED_CHANNEL = "trilium-lens-changed";

function findTriliumExe(): string | null {
  if (process.platform !== "win32") return null;
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
  const rootDir = path.join(localAppData, "trilium");
  const direct = path.join(rootDir, "trilium.exe");
  if (existsSync(direct)) return direct;
  if (existsSync(rootDir)) {
    try {
      const dirs = readdirSync(rootDir)
        .filter((d) => d.startsWith("app-"))
        .sort()
        .reverse();
      for (const d of dirs) {
        const candidate = path.join(rootDir, d, "trilium.exe");
        if (existsSync(candidate)) return candidate;
      }
    } catch {
      // ignore
    }
  }
  return null;
}

function activateOrLaunchTriliumDesktop(): Promise<"activated" | "launched" | "clipboard_only"> {
  if (process.platform === "win32") {
    const psScript = `
$proc = Get-Process -Name "trilium" -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if ($proc) {
  Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class Win32Focus { [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd); [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow); }' -ErrorAction SilentlyContinue | Out-Null
  [Win32Focus]::ShowWindowAsync($proc.MainWindowHandle, 9) | Out-Null
  [Win32Focus]::SetForegroundWindow($proc.MainWindowHandle) | Out-Null
  Write-Output "activated"
} else {
  Write-Output "not_running"
}
`;
    return new Promise((resolve) => {
      execFile(
        "powershell.exe",
        ["-NoProfile", "-Command", psScript],
        { timeout: 6_000, windowsHide: true },
        (_err, stdout) => {
          if (String(stdout ?? "").includes("activated")) {
            resolve("activated");
            return;
          }
          const exe = findTriliumExe();
          if (exe) {
            try {
              execFile(exe, [], { windowsHide: false }, () => {});
              resolve("launched");
              return;
            } catch {
              // fall through
            }
          }
          resolve("clipboard_only");
        },
      );
    });
  }
  return Promise.resolve("clipboard_only");
}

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

    trilium_open_desktop: async ({ noteId }) => {
      const method = await activateOrLaunchTriliumDesktop();
      return {
        ok: true as const,
        data: {
          method,
          noteUrl: buildNoteUrl(DEFAULT_TRILIUM_BASE_URL, noteId),
        },
      };
    },

    trilium_open_browser: async ({ noteId }) => {
      const noteUrl = buildNoteUrl(DEFAULT_TRILIUM_BASE_URL, noteId);
      const opened = await new Promise<boolean>((resolve) => {
        const cmd =
          process.platform === "win32"
            ? "cmd.exe"
            : process.platform === "darwin"
              ? "open"
              : "xdg-open";
        const args = process.platform === "win32" ? ["/c", "start", "", noteUrl] : [noteUrl];
        execFile(cmd, args, { windowsHide: true, timeout: 8_000 }, (err) => {
          resolve(!err);
        });
      });
      return {
        ok: true as const,
        data: { opened, noteUrl },
      };
    },

    trilium_ask_agent: async ({ noteId, question, mode = "new", projectId, threadId }) => {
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
        if (mode === "active") {
          let targetThreadId = (threadId || "").trim();
          if (!targetThreadId) {
            const list = await bb.sdk.threads.list({ limit: 30, archived: false, includeHidden: false });
            const candidates = Array.isArray(list) ? list : [];
            candidates.sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
            targetThreadId = candidates[0]?.id || "";
          }
          if (targetThreadId) {
            await bb.sdk.threads.send({
              threadId: targetThreadId,
              mode: "auto",
              input: [{ type: "text", text: prompt, mentions: [] }],
            });
            bb.log.info(`trilium_ask_agent sent to active threadId=${targetThreadId} noteId=${note.id}`);
            return {
              ok: true as const,
              data: {
                summaryRu: "",
                threadId: targetThreadId,
              },
            };
          }
        }

        const projects = await bb.sdk.projects.list({ includePersonal: true });
        const targetProject =
          (projectId ? projects.find((p) => p.id === projectId) : undefined) ??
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

        bb.log.info(`trilium_ask_agent spawned threadId=${thread.id} for noteId=${note.id}`);
        return {
          ok: true as const,
          data: {
            summaryRu: "",
            threadId: thread.id,
          },
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message.slice(0, 120) : "unknown_error";
        bb.log.warn(`trilium_ask_agent failed mode=${mode} noteId=${note.id}: ${msg}`);
        return {
          ok: false as const,
          error: { code: "INTERNAL" as const, message: `${S.errAgentSpawn} (${msg})` },
        };
      }
    },
  });
}
