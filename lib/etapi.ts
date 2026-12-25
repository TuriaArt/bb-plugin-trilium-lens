import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { deriveNoteTitle, plainTextToHtml, sanitizeToPreview } from "./sanitize.js";
import { buildEtapiSearchQuery } from "./search.js";
import { S } from "./strings.js";
import type {
  BranchOption,
  CaptureInput,
  NoteLabel,
  NoteRelation,
  RpcError,
  RpcResult,
  SearchQuery,
  SearchResult,
  Topic,
  TriliumNote,
} from "./types.js";

export const DEFAULT_TRILIUM_BASE_URL = "http://localhost:37840";
const ETAPI_TIMEOUT_MS = 10_000;
const RUNNER_TIMEOUT_MS = 16_000;
const TOPICS_CACHE_TTL_MS = 60_000;
const BRANCHES_CACHE_TTL_MS = 120_000;

interface RawEtapiAttribute {
  attributeId?: string;
  noteId?: string;
  type?: string;
  name?: string;
  value?: string;
}

export interface RawEtapiNote {
  noteId?: string;
  isProtected?: boolean;
  title?: string;
  type?: string;
  mime?: string;
  dateModified?: string;
  utcDateModified?: string;
  parentNoteIds?: string[];
  attributes?: RawEtapiAttribute[];
}

export type WorkerRequest =
  | { op: "status"; baseUrl: string; timeoutMs: number }
  | {
      op: "search";
      baseUrl: string;
      timeoutMs: number;
      query: string;
      ancestorNoteId?: string;
      includePreview?: boolean;
      limit: number;
      offset: number;
    }
  | { op: "detail"; baseUrl: string; timeoutMs: number; noteId: string }
  | { op: "topics"; baseUrl: string; timeoutMs: number; query?: string; ancestorNoteId?: string }
  | { op: "project_labels"; baseUrl: string; timeoutMs: number }
  | { op: "branches"; baseUrl: string; timeoutMs: number }
  | {
      op: "capture";
      baseUrl: string;
      timeoutMs: number;
      parentNoteId: string;
      title: string;
      content: string;
      labels: NoteLabel[];
    };

export interface WorkerResponse {
  ok: boolean;
  errorCode?: RpcError["code"] | "MISSING_TOKEN" | "HTTP_ERROR";
  status?: number;
  message?: string;
  data?: unknown;
}

export type EtapiWorkerRunner = (req: WorkerRequest) => Promise<WorkerResponse>;

/**
 * Разрешает только localhost / 127.0.0.1 / [::1] (contracts/trilium-etapi.md).
 */
export function isLocalhostUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
  } catch {
    return false;
  }
}

export function normalizeBaseUrl(rawUrl?: string): string {
  const value = (rawUrl || DEFAULT_TRILIUM_BASE_URL).trim().replace(/\/+$/, "");
  return value.replace(/\/etapi$/i, "");
}

export function buildNoteUrl(baseUrl: string, noteId: string): string {
  return `${normalizeBaseUrl(baseUrl)}/#root/${encodeURIComponent(noteId)}`;
}

/**
 * Собирает self-contained worker script, запускаемый через Blind Vault:
 * `bb blind-vault run --with BB_TOKEN -- node <worker.mjs> <req.json>`
 * Скрипт никогда не выводит токен и содержимое защищённых заметок.
 */
const WORKER_SCRIPT = `
import { readFileSync } from "node:fs";

const reqPath = process.argv[2];
if (!reqPath) {
  console.log(JSON.stringify({ ok: false, errorCode: "INTERNAL", message: "Missing request path" }));
  process.exit(1);
}

const req = JSON.parse(readFileSync(reqPath, "utf8"));
const token = (process.env.BB_TOKEN || "").trim();
if (!token) {
  console.log(JSON.stringify({ ok: false, errorCode: "MISSING_TOKEN", message: "BB_TOKEN missing" }));
  process.exit(0);
}

const baseUrl = String(req.baseUrl || "").replace(/\\/+$/, "") + "/etapi";
const timeoutMs = Number(req.timeoutMs) || 10000;
const headers = { Authorization: token };

async function etapiFetch(pathname, init = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(baseUrl + pathname, {
      ...init,
      headers: { ...headers, ...(init.headers || {}) },
      signal: ctrl.signal,
    });
    return resp;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJson(pathname, init) {
  const resp = await etapiFetch(pathname, init);
  if (resp.status === 404) return { notFound: true, status: 404 };
  if (!resp.ok) return { error: true, status: resp.status };
  return { ok: true, data: await resp.json() };
}

async function fetchNoteMeta(noteId, cache) {
  if (cache.has(noteId)) return cache.get(noteId);
  const res = await fetchJson("/notes/" + encodeURIComponent(noteId));
  if (!res.ok || !res.data || res.data.isProtected) {
    cache.set(noteId, null);
    return null;
  }
  cache.set(noteId, res.data);
  return res.data;
}

async function resolveParentPath(note, cache) {
  const pathTitles = [];
  let currentParentId = Array.isArray(note.parentNoteIds) ? note.parentNoteIds[0] : null;
  const visited = new Set([note.noteId]);
  let depth = 0;
  while (currentParentId && currentParentId !== "root" && !visited.has(currentParentId) && depth < 3) {
    visited.add(currentParentId);
    const parent = await fetchNoteMeta(currentParentId, cache);
    if (!parent) break;
    const t = String(parent.title || "").trim();
    if (t && t !== "root") pathTitles.unshift(t);
    currentParentId = Array.isArray(parent.parentNoteIds) ? parent.parentNoteIds[0] : null;
    depth++;
  }
  return pathTitles;
}

async function enrichRelations(note, cache) {
  const attrs = Array.isArray(note.attributes) ? note.attributes : [];
  const rels = attrs.filter((a) => a && a.type === "relation" && a.value && a.name !== "template");
  const out = [];
  for (const r of rels.slice(0, 15)) {
    const target = await fetchNoteMeta(String(r.value), cache);
    if (!target) continue;
    out.push({
      name: String(r.name || "relatedTo"),
      targetNoteId: String(r.value),
      targetTitle: String(target.title || "").trim(),
    });
  }
  return out;
}

async function run() {
  if (req.op === "status") {
    const res = await fetchJson("/app-info");
    if (!res.ok) {
      return { ok: false, errorCode: "TRILIUM_UNAVAILABLE", status: res.status };
    }
    return { ok: true, data: { appVersion: res.data?.appVersion || "" } };
  }

  if (req.op === "search") {
    const fetchLimit = Math.min(200, Math.max(1, (req.offset || 0) + (req.limit || 50) + 1));
    let url = "/notes?search=" + encodeURIComponent(req.query) + "&limit=" + fetchLimit;
    if (req.ancestorNoteId) {
      url += "&ancestorNoteId=" + encodeURIComponent(req.ancestorNoteId);
    }
    const res = await fetchJson(url);
    if (!res.ok) return { ok: false, errorCode: "TRILIUM_UNAVAILABLE", status: res.status };
    const all = Array.isArray(res.data?.results) ? res.data.results : [];
    const safe = all.filter((n) => n && n.noteId && !n.isProtected);
    const offset = Math.max(0, Number(req.offset) || 0);
    const limit = Math.max(1, Math.min(50, Number(req.limit) || 50));
    const page = safe.slice(offset, offset + limit);
    const hasMore = safe.length > offset + limit;
    const cache = new Map();
    for (const n of safe) cache.set(n.noteId, n);
    const enriched = await Promise.all(
      page.map(async (n) => {
        const [parentPath, relations, content] = await Promise.all([
          resolveParentPath(n, cache),
          enrichRelations(n, cache),
          req.includePreview && n.type !== "image" && n.type !== "file"
            ? (async () => {
                try {
                  const ctrl = new AbortController();
                  const timer = setTimeout(() => ctrl.abort(), 3000);
                  try {
                    const contentResp = await fetch(
                      baseUrl + "/notes/" + encodeURIComponent(n.noteId) + "/content",
                      { headers, signal: ctrl.signal },
                    );
                    if (!contentResp.ok) return "";
                    const raw = await contentResp.text();
                    return raw.length > 4000 ? raw.slice(0, 4000) : raw;
                  } finally {
                    clearTimeout(timer);
                  }
                } catch {
                  return "";
                }
              })()
            : Promise.resolve(""),
        ]);
        return { note: n, parentPath, relations, content };
      }),
    );
    return { ok: true, data: { items: enriched, hasMore } };
  }

  if (req.op === "detail") {
    const res = await fetchJson("/notes/" + encodeURIComponent(req.noteId));
    if (res.notFound) return { ok: false, errorCode: "NOT_FOUND" };
    if (!res.ok || !res.data) return { ok: false, errorCode: "TRILIUM_UNAVAILABLE", status: res.status };
    if (res.data.isProtected) return { ok: false, errorCode: "PROTECTED_NOTE" };
    const cache = new Map([[res.data.noteId, res.data]]);
    const parentPath = await resolveParentPath(res.data, cache);
    const relations = await enrichRelations(res.data, cache);
    let content = "";
    const contentResp = await etapiFetch("/notes/" + encodeURIComponent(req.noteId) + "/content");
    if (contentResp.ok) {
      const rawContent = await contentResp.text();
      content = rawContent.length > 12000 ? rawContent.slice(0, 12000) : rawContent;
    } else if (contentResp.status === 404) {
      return { ok: false, errorCode: "NOT_FOUND" };
    }
    return { ok: true, data: { note: res.data, parentPath, relations, content } };
  }

  if (req.op === "topics") {
    let url = "/notes?search=" + encodeURIComponent(req.query || "#topic") + "&limit=1000";
    if (req.ancestorNoteId) {
      url += "&ancestorNoteId=" + encodeURIComponent(req.ancestorNoteId);
    }
    const res = await fetchJson(url);
    if (!res.ok) return { ok: false, errorCode: "TRILIUM_UNAVAILABLE", status: res.status };
    const all = Array.isArray(res.data?.results) ? res.data.results : [];
    const counts = new Map();
    for (const n of all) {
      if (!n || n.isProtected || !Array.isArray(n.attributes)) continue;
      const seenInNote = new Set();
      for (const a of n.attributes) {
        if (a && a.type === "label" && a.name === "topic") {
          const val = String(a.value || "").trim();
          if (val && !seenInNote.has(val)) {
            seenInNote.add(val);
            counts.set(val, (counts.get(val) || 0) + 1);
          }
        }
      }
    }
    const topics = Array.from(counts.entries()).map(([value, count]) => ({ value, count }));
    return { ok: true, data: { topics } };
  }

  if (req.op === "project_labels") {
    const res = await fetchJson("/notes?search=" + encodeURIComponent("#project") + "&limit=1000");
    if (!res.ok) return { ok: false, errorCode: "TRILIUM_UNAVAILABLE", status: res.status };
    const all = Array.isArray(res.data?.results) ? res.data.results : [];
    const counts = new Map();
    for (const n of all) {
      if (!n || n.isProtected || !Array.isArray(n.attributes)) continue;
      const seenInNote = new Set();
      for (const a of n.attributes) {
        if (a && a.type === "label" && a.name === "project") {
          const val = String(a.value || "").trim();
          if (val && !seenInNote.has(val)) {
            seenInNote.add(val);
            counts.set(val, (counts.get(val) || 0) + 1);
          }
        }
      }
    }
    const labels = Array.from(counts.entries()).map(([value, count]) => ({ value, count }));
    return { ok: true, data: { labels } };
  }

  if (req.op === "branches") {
    const res = await fetchJson("/notes?search=" + encodeURIComponent("note.type = book note.isProtected = false note.isArchived = false") + "&limit=120");
    if (!res.ok) return { ok: false, errorCode: "TRILIUM_UNAVAILABLE", status: res.status };
    const all = Array.isArray(res.data?.results) ? res.data.results : [];
    const safe = all.filter((n) => n && n.noteId && !n.isProtected && n.noteId !== "_hidden");
    const cache = new Map();
    for (const n of safe) cache.set(n.noteId, n);
    // Также добавим заметки верхнего уровня под root (включая текстовые контейнеры)
    const rootRes = await fetchJson(
      "/notes?search=" +
        encodeURIComponent("note.parents.noteId = root note.isProtected = false note.isArchived = false") +
        "&limit=30",
    );
    if (rootRes.ok && Array.isArray(rootRes.data?.results)) {
      for (const n of rootRes.data.results) {
        if (n && n.noteId && !n.isProtected && n.noteId !== "_hidden" && !cache.has(n.noteId)) {
          cache.set(n.noteId, n);
          safe.unshift(n);
        }
      }
    }
    const branches = [];
    for (const n of safe.slice(0, 80)) {
      const parentPath = await resolveParentPath(n, cache);
      branches.push({
        id: String(n.noteId),
        title: String(n.title || "").trim(),
        parentPath,
        type: String(n.type || "book"),
      });
    }
    return { ok: true, data: { branches } };
  }

  if (req.op === "capture") {
    const created = await fetchJson("/create-note", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        parentNoteId: req.parentNoteId,
        title: req.title,
        type: "text",
        content: req.content,
      }),
    });
    if (!created.ok || !created.data?.note?.noteId) {
      return { ok: false, errorCode: "TRILIUM_UNAVAILABLE", status: created.status };
    }
    const noteId = String(created.data.note.noteId);
    const title = String(created.data.note.title || req.title);
    for (const label of req.labels || []) {
      if (!label?.name) continue;
      await fetchJson("/attributes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          noteId,
          type: "label",
          name: label.name,
          value: label.value || "",
        }),
      });
    }
    return { ok: true, data: { noteId, title } };
  }

  return { ok: false, errorCode: "INTERNAL", message: "Unknown op" };
}

run()
  .then((res) => console.log(JSON.stringify(res)))
  .catch((err) => {
    const isAbort = err && (err.name === "AbortError" || String(err).includes("aborted"));
    console.log(JSON.stringify({
      ok: false,
      errorCode: "TRILIUM_UNAVAILABLE",
      message: isAbort ? "timeout" : "network_error",
    }));
  });
`;

let cachedWorkerPath: string | null = null;

async function ensureWorkerScript(): Promise<string> {
  if (cachedWorkerPath && existsSync(cachedWorkerPath)) {
    return cachedWorkerPath;
  }
  const hash = createHash("sha256").update(WORKER_SCRIPT).digest("hex").slice(0, 12);
  const filePath = path.join(os.tmpdir(), `bb-trilium-lens-worker-${hash}.mjs`);
  await writeFile(filePath, WORKER_SCRIPT, "utf8");
  cachedWorkerPath = filePath;
  return filePath;
}

function resolveBbCmd(): { cmd: string; prefixArgs: string[] } {
  if (process.platform !== "win32") {
    const envCli = process.env.BB_CLI?.trim();
    return { cmd: envCli || "bb", prefixArgs: [] };
  }
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
  const envCli = process.env.BB_CLI?.trim();
  const candidates: string[] = [];
  if (envCli) {
    if (!envCli.toLowerCase().endsWith(".cmd")) candidates.push(`${envCli}.cmd`);
    candidates.push(envCli);
  }
  for (const appDir of ["GG", "bb"]) {
    candidates.push(
      path.join(
        localAppData,
        "Programs",
        appDir,
        "resources",
        "app.asar.unpacked",
        "node_modules",
        "bb-app",
        "host-daemon",
        "dist",
        "bb.cmd",
      ),
    );
  }
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    const trimmed = dir.trim();
    if (!trimmed) continue;
    candidates.push(path.join(trimmed, "bb.cmd"), path.join(trimmed, "bb.exe"));
  }
  const bbCmd = candidates.find((p) => existsSync(p));
  if (bbCmd) {
    return bbCmd.toLowerCase().endsWith(".cmd")
      ? { cmd: "cmd.exe", prefixArgs: ["/c", bbCmd] }
      : { cmd: bbCmd, prefixArgs: [] };
  }
  return { cmd: "cmd.exe", prefixArgs: ["/c", "bb"] };
}

export const defaultBlindVaultRunner: EtapiWorkerRunner = async (req) => {
  const workerPath = await ensureWorkerScript();
  const reqFile = path.join(
    os.tmpdir(),
    `bb-trilium-lens-req-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.json`,
  );
  await writeFile(reqFile, JSON.stringify(req), "utf8");

  const { cmd, prefixArgs } = resolveBbCmd();

  return new Promise<WorkerResponse>((resolve) => {
    execFile(
      cmd,
      [...prefixArgs, "blind-vault", "run", "--with", "BB_TOKEN", "--", process.execPath, workerPath, reqFile],
      { timeout: RUNNER_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
      async (error, stdout) => {
        try {
          await unlink(reqFile);
        } catch {
          // ignore cleanup failure
        }

        const raw = String(stdout ?? "").trim();
        const idx = raw.indexOf("{");
        if (idx >= 0) {
          try {
            const parsed = JSON.parse(raw.slice(idx)) as WorkerResponse;
            resolve(parsed);
            return;
          } catch {
            // fall through
          }
        }
        resolve({
          ok: false,
          errorCode: "TRILIUM_UNAVAILABLE",
          message: error ? "runner_failed" : "invalid_response",
        });
      },
    );
  });
};

export function mapRawNote(
  raw: RawEtapiNote,
  parentPath: string[] = [],
  relations: NoteRelation[] = [],
  preview = "",
): TriliumNote {
  const attrs = Array.isArray(raw.attributes) ? raw.attributes : [];
  const labels: NoteLabel[] = attrs
    .filter((a): a is RawEtapiAttribute => Boolean(a && a.type === "label" && a.name))
    .map((a) => ({
      name: String(a.name),
      value: String(a.value ?? ""),
    }));

  const rawTitle = String(raw.title ?? "").trim();
  const dateModified = String(raw.utcDateModified || raw.dateModified || "");

  return {
    id: String(raw.noteId || ""),
    title: rawTitle || S.untitledNote,
    type: String(raw.type || "text"),
    mime: String(raw.mime || ""),
    parentPath,
    labels,
    relations,
    preview,
    dateModified,
    isProtected: Boolean(raw.isProtected),
  };
}

function mapWorkerError(resp: WorkerResponse): RpcError {
  switch (resp.errorCode) {
    case "MISSING_TOKEN":
      return { code: "TRILIUM_UNAVAILABLE", message: S.errMissingToken };
    case "PROTECTED_NOTE":
      return { code: "PROTECTED_NOTE", message: S.noteProtected };
    case "NOT_FOUND":
      return { code: "NOT_FOUND", message: S.noteMissing };
    case "VALIDATION":
      return { code: "VALIDATION", message: resp.message || S.errValidationEmpty };
    case "TRILIUM_UNAVAILABLE":
    case "HTTP_ERROR":
      return { code: "TRILIUM_UNAVAILABLE", message: S.errTriliumUnavailable };
    default:
      return { code: "INTERNAL", message: S.errInternal };
  }
}

export interface TriliumEtapiClient {
  readonly baseUrl: string;
  status(): Promise<RpcResult<{ connected: boolean; baseUrl: string; triliumVersion?: string; checkedAt: string }>>;
  search(query: SearchQuery): Promise<RpcResult<SearchResult>>;
  recent(options?: number | { limit?: number; includePreview?: boolean; project?: string; ancestorNoteId?: string }): Promise<RpcResult<SearchResult>>;
  noteDetail(noteId: string): Promise<RpcResult<{ note: TriliumNote; relations: NoteRelation[]; contentPreview: string; truncated: boolean }>>;
  topics(options?: boolean | { refresh?: boolean; project?: string; ancestorNoteId?: string }): Promise<RpcResult<{ topics: Topic[]; generatedAt: string; cached: boolean }>>;
  projectLabels(refresh?: boolean): Promise<RpcResult<{ labels: Topic[] }>>;
  branches(refresh?: boolean): Promise<RpcResult<{ branches: BranchOption[] }>>;
  capture(input: CaptureInput): Promise<RpcResult<{ noteId: string; title: string; url: string }>>;
}

export function createTriliumClient(options?: {
  baseUrl?: string;
  runner?: EtapiWorkerRunner;
  logger?: { info: (msg: string) => void; warn: (msg: string) => void };
}): TriliumEtapiClient {
  const baseUrl = normalizeBaseUrl(options?.baseUrl);
  const runner = options?.runner ?? defaultBlindVaultRunner;
  const log = options?.logger;

  const topicsCacheMap = new Map<string, { topics: Topic[]; generatedAt: string; expiresAt: number }>();
  let projectLabelsCache: { labels: Topic[]; expiresAt: number } | null = null;
  let branchesCache: { branches: BranchOption[]; expiresAt: number } | null = null;

  const ensureLocal = (): RpcError | null => {
    if (!isLocalhostUrl(baseUrl)) {
      return { code: "VALIDATION", message: S.errNonLocalhost };
    }
    return null;
  };

  const runSearchInternal = async (
    etapiQuery: string,
    limit: number,
    offset: number,
    ancestorNoteId?: string,
    includePreview?: boolean,
  ): Promise<RpcResult<SearchResult>> => {
    const localErr = ensureLocal();
    if (localErr) return { ok: false, error: localErr };

    const started = Date.now();
    const cleanAncestor = (ancestorNoteId || "").trim() || undefined;
    const resp = await runner({
      op: "search",
      baseUrl,
      timeoutMs: ETAPI_TIMEOUT_MS,
      query: etapiQuery,
      ancestorNoteId: cleanAncestor,
      includePreview: Boolean(includePreview),
      limit,
      offset,
    });

    if (!resp.ok) {
      const error = mapWorkerError(resp);
      log?.warn(`trilium_search failed: code=${error.code} reason=${resp.message || resp.status || "unknown"}`);
      return { ok: false, error };
    }

    const data = resp.data as {
      items?: Array<{ note: RawEtapiNote; parentPath?: string[]; relations?: NoteRelation[]; content?: string }>;
      hasMore?: boolean;
    };

    const rawItems = Array.isArray(data?.items) ? data.items : [];
    const items: TriliumNote[] = [];
    for (const entry of rawItems) {
      if (!entry?.note || entry.note.isProtected) continue;
      const preview =
        includePreview && entry.content
          ? sanitizeToPreview(String(entry.content), 420).text
          : "";
      items.push(
        mapRawNote(
          entry.note,
          Array.isArray(entry.parentPath) ? entry.parentPath : [],
          Array.isArray(entry.relations) ? entry.relations : [],
          preview,
        ),
      );
    }

    return {
      ok: true,
      data: {
        items,
        hasMore: Boolean(data?.hasMore),
        tookMs: Date.now() - started,
      },
    };
  };

  return {
    baseUrl,

    async status() {
      const checkedAt = new Date().toISOString();
      const localErr = ensureLocal();
      if (localErr) return { ok: false, error: localErr };

      const resp = await runner({ op: "status", baseUrl, timeoutMs: ETAPI_TIMEOUT_MS });
      if (!resp.ok) {
        return {
          ok: true,
          data: { connected: false, baseUrl, checkedAt },
        };
      }
      const data = resp.data as { appVersion?: string } | undefined;
      return {
        ok: true,
        data: {
          connected: true,
          baseUrl,
          triliumVersion: data?.appVersion || undefined,
          checkedAt,
        },
      };
    },

    async search(query) {
      const hasText = query.text.trim().length > 0;
      const hasTopics = query.topics.length > 0;
      const hasProject = Boolean(query.project?.trim());
      const hasAncestor = Boolean(query.ancestorNoteId?.trim());
      if (!hasText && !hasTopics && !hasProject && !hasAncestor) {
        return { ok: false, error: { code: "VALIDATION", message: S.errValidationEmpty } };
      }
      const limit = Math.max(1, Math.min(50, query.limit ?? 50));
      const offset = Math.max(0, query.offset ?? 0);
      const etapiQuery = buildEtapiSearchQuery({
        text: query.text,
        topics: query.topics,
        topicMode: query.topicMode,
        project: query.project,
        recentFallback: !hasText && !hasTopics,
      });
      return runSearchInternal(etapiQuery, limit, offset, query.ancestorNoteId, query.includePreview);
    },

    async recent(options) {
      const opts = typeof options === "number" ? { limit: options } : options ?? {};
      const safeLimit = Math.max(1, Math.min(50, opts.limit ?? 20));
      const etapiQuery = buildEtapiSearchQuery({
        text: "",
        topics: [],
        project: opts.project,
        recentFallback: true,
      });
      return runSearchInternal(etapiQuery, safeLimit, 0, opts.ancestorNoteId, opts.includePreview);
    },

    async noteDetail(noteId) {
      const localErr = ensureLocal();
      if (localErr) return { ok: false, error: localErr };

      const resp = await runner({ op: "detail", baseUrl, timeoutMs: ETAPI_TIMEOUT_MS, noteId });
      if (!resp.ok) {
        const error = mapWorkerError(resp);
        log?.warn(`trilium_note_detail failed: code=${error.code} noteId=${noteId}`);
        return { ok: false, error };
      }

      const data = resp.data as {
        note?: RawEtapiNote;
        parentPath?: string[];
        relations?: NoteRelation[];
        content?: string;
      };

      if (!data?.note) {
        return { ok: false, error: { code: "NOT_FOUND", message: S.noteMissing } };
      }
      if (data.note.isProtected) {
        return { ok: false, error: { code: "PROTECTED_NOTE", message: S.noteProtected } };
      }

      const { text: contentPreview, truncated } = sanitizeToPreview(String(data.content ?? ""));
      const relations = Array.isArray(data.relations) ? data.relations : [];
      const note = mapRawNote(
        data.note,
        Array.isArray(data.parentPath) ? data.parentPath : [],
        relations,
        contentPreview,
      );

      return {
        ok: true,
        data: { note, relations, contentPreview, truncated },
      };
    },

    async topics(options) {
      const localErr = ensureLocal();
      if (localErr) return { ok: false, error: localErr };

      const opts = typeof options === "boolean" ? { refresh: options } : options ?? {};
      const refresh = Boolean(opts.refresh);
      const cleanProject = (opts.project || "").trim();
      const cleanAncestor = (opts.ancestorNoteId || "").trim() || undefined;
      const cacheKey = `${cleanAncestor || ""}::${cleanProject}`;

      const cachedEntry = topicsCacheMap.get(cacheKey);
      if (!refresh && cachedEntry && Date.now() < cachedEntry.expiresAt) {
        return {
          ok: true,
          data: {
            topics: cachedEntry.topics,
            generatedAt: cachedEntry.generatedAt,
            cached: true,
          },
        };
      }

      const topicQuery = cleanProject
        ? buildEtapiSearchQuery({ text: "#topic", topics: [], project: cleanProject })
        : "#topic";
      const resp = await runner({
        op: "topics",
        baseUrl,
        timeoutMs: ETAPI_TIMEOUT_MS,
        query: topicQuery,
        ancestorNoteId: cleanAncestor,
      });
      if (!resp.ok) {
        const error = mapWorkerError(resp);
        log?.warn(`trilium_topics failed: code=${error.code}`);
        return { ok: false, error };
      }

      const data = resp.data as { topics?: Array<{ value: string; count: number }> };
      const topics = (Array.isArray(data?.topics) ? data.topics : [])
        .filter((t) => t && t.value && t.count >= 1)
        .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, "ru"));

      const generatedAt = new Date().toISOString();
      topicsCacheMap.set(cacheKey, { topics, generatedAt, expiresAt: Date.now() + TOPICS_CACHE_TTL_MS });

      return {
        ok: true,
        data: { topics, generatedAt, cached: false },
      };
    },

    async projectLabels(refresh = false) {
      const localErr = ensureLocal();
      if (localErr) return { ok: false, error: localErr };

      if (!refresh && projectLabelsCache && Date.now() < projectLabelsCache.expiresAt) {
        return { ok: true, data: { labels: projectLabelsCache.labels } };
      }

      const resp = await runner({ op: "project_labels", baseUrl, timeoutMs: ETAPI_TIMEOUT_MS });
      if (!resp.ok) {
        const error = mapWorkerError(resp);
        log?.warn(`trilium_project_labels failed: code=${error.code}`);
        return { ok: false, error };
      }

      const data = resp.data as { labels?: Array<{ value: string; count: number }> };
      const labels = (Array.isArray(data?.labels) ? data.labels : [])
        .filter((t) => t && t.value && t.count >= 1)
        .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, "ru"));

      projectLabelsCache = { labels, expiresAt: Date.now() + TOPICS_CACHE_TTL_MS };
      return { ok: true, data: { labels } };
    },

    async branches(refresh = false) {
      const localErr = ensureLocal();
      if (localErr) return { ok: false, error: localErr };

      if (!refresh && branchesCache && Date.now() < branchesCache.expiresAt) {
        return { ok: true, data: { branches: branchesCache.branches } };
      }

      const resp = await runner({ op: "branches", baseUrl, timeoutMs: ETAPI_TIMEOUT_MS });
      if (!resp.ok) {
        const error = mapWorkerError(resp);
        log?.warn(`trilium_branches failed: code=${error.code}`);
        return { ok: false, error };
      }

      const data = resp.data as { branches?: BranchOption[] };
      const rawBranches = Array.isArray(data?.branches) ? data.branches : [];
      const seen = new Set<string>();
      const branches: BranchOption[] = [];
      for (const b of rawBranches) {
        if (!b?.id || seen.has(b.id)) continue;
        seen.add(b.id);
        branches.push({
          id: b.id,
          title: b.title || S.untitledNote,
          parentPath: Array.isArray(b.parentPath) ? b.parentPath : [],
          type: b.type || "book",
        });
      }
      branchesCache = { branches, expiresAt: Date.now() + BRANCHES_CACHE_TTL_MS };
      return { ok: true, data: { branches } };
    },

    async capture(input) {
      const localErr = ensureLocal();
      if (localErr) return { ok: false, error: localErr };

      const text = input.text.trim();
      if (!text || text.length > 10_000) {
        return { ok: false, error: { code: "VALIDATION", message: S.errValidationText } };
      }
      const parentNoteId = input.parentNoteId.trim();
      if (!parentNoteId) {
        return { ok: false, error: { code: "VALIDATION", message: S.errValidationBranch } };
      }
      const labels = (input.labels ?? []).slice(0, 10);
      const title = deriveNoteTitle(text);
      const content = plainTextToHtml(text);

      const resp = await runner({
        op: "capture",
        baseUrl,
        timeoutMs: ETAPI_TIMEOUT_MS,
        parentNoteId,
        title,
        content,
        labels,
      });

      if (!resp.ok) {
        const error = mapWorkerError(resp);
        log?.warn(`trilium_capture failed: code=${error.code}`);
        return { ok: false, error };
      }

      const data = resp.data as { noteId?: string; title?: string };
      const noteId = String(data?.noteId || "");
      if (!noteId) {
        return { ok: false, error: { code: "INTERNAL", message: S.errInternal } };
      }

      // Сбрасываем кэш тем и меток проектов, чтобы новые значения сразу подтянулись
      topicsCacheMap.clear();
      projectLabelsCache = null;

      return {
        ok: true,
        data: {
          noteId,
          title: String(data?.title || title),
          url: buildNoteUrl(baseUrl, noteId),
        },
      };
    },
  };
}
