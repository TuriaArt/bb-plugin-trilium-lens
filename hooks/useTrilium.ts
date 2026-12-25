import { useCallback, useEffect, useRef, useState } from "react";
import { useRealtime, useRpc } from "@get-bb/plugin-sdk/app";
import type { rpcContract } from "../lib/rpc-contract";
import { S } from "../lib/strings";
import type {
  BranchOption,
  CaptureInput,
  FeedViewMode,
  LayoutMode,
  NoteRelation,
  RpcError,
  Topic,
  TopicMode,
  TriliumNote,
  WidgetConnectionState,
} from "../lib/types";

export interface NoteDetailData {
  note: TriliumNote;
  relations: NoteRelation[];
  contentPreview: string;
  truncated: boolean;
}

export interface ActiveProjectFilter {
  ancestorNoteId?: string;
  project?: string;
}

const CHANGED_CHANNEL = "trilium-lens-changed";
const SEARCH_DEBOUNCE_MS = 250;
const STATUS_POLL_MS = 30_000;

export function useTrilium(projectFilter?: ActiveProjectFilter) {
  const rpc = useRpc<typeof rpcContract>();
  const rpcRef = useRef(rpc);
  rpcRef.current = rpc;
  const activeAncestor = (projectFilter?.ancestorNoteId || "").trim() || undefined;
  const activeProject = (projectFilter?.project || "").trim() || undefined;

  const [connectionState, setConnectionState] = useState<WidgetConnectionState>("connecting");
  const [triliumVersion, setTriliumVersion] = useState<string | undefined>();
  const [baseUrl, setBaseUrl] = useState("http://localhost:37840");

  const [queryText, setQueryText] = useState("");
  const [selectedTopics, setSelectedTopics] = useState<string[]>([]);
  const [topicMode, setTopicModeState] = useState<TopicMode>(() => {
    try {
      return window.localStorage.getItem("trilium-lens:topicMode") === "and" ? "and" : "or";
    } catch {
      return "or";
    }
  });
  const [viewMode, setViewModeState] = useState<FeedViewMode>(() => {
    try {
      const saved = window.localStorage.getItem("trilium-lens:viewMode");
      if (saved === "medium" || saved === "expanded") return saved;
    } catch {
      // ignore
    }
    return "compact";
  });
  const [layoutMode, setLayoutModeState] = useState<LayoutMode>(() => {
    try {
      const saved = window.localStorage.getItem("trilium-lens:layoutMode");
      if (saved === "cols2" || saved === "grid") return saved;
    } catch {
      // ignore
    }
    return "list";
  });
  const [items, setItems] = useState<TriliumNote[]>([]);

  const setTopicMode = useCallback((mode: TopicMode) => {
    setTopicModeState(mode);
    try {
      window.localStorage.setItem("trilium-lens:topicMode", mode);
    } catch {
      // ignore
    }
  }, []);

  const setViewMode = useCallback((mode: FeedViewMode) => {
    setViewModeState(mode);
    try {
      window.localStorage.setItem("trilium-lens:viewMode", mode);
    } catch {
      // ignore
    }
  }, []);

  const setLayoutMode = useCallback((mode: LayoutMode) => {
    setLayoutModeState(mode);
    try {
      window.localStorage.setItem("trilium-lens:layoutMode", mode);
    } catch {
      // ignore
    }
  }, []);
  const [isRecentMode, setIsRecentMode] = useState(true);
  const [hasMore, setHasMore] = useState(false);
  const [tookMs, setTookMs] = useState<number | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [searchError, setSearchError] = useState<RpcError | null>(null);

  const [topics, setTopics] = useState<Topic[]>([]);
  const [isLoadingTopics, setIsLoadingTopics] = useState(false);
  const [topicsError, setTopicsError] = useState<string | null>(null);
  const [projectLabels, setProjectLabels] = useState<Topic[]>([]);
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [isLoadingBranches, setIsLoadingBranches] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);

  const requestSeqRef = useRef(0);
  const offsetRef = useRef(0);
  const detailCacheRef = useRef(new Map<string, NoteDetailData>());
  const lastTopicsFilterRef = useRef<string | null>(null);

  const formatCaughtError = (err: unknown): string => {
    if (err && typeof err === "object" && "message" in err && typeof (err as { message?: unknown }).message === "string") {
      const msg = (err as { message: string }).message.trim();
      if (msg) return `${S.errTriliumUnavailable} (${msg.slice(0, 140)})`;
    }
    return S.errTriliumUnavailable;
  };

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  const checkStatus = useCallback(async () => {
    try {
      const res = await rpcRef.current.call("trilium_status", {});
      if (res.ok) {
        setBaseUrl(res.data.baseUrl);
        setTriliumVersion(res.data.triliumVersion);
        setConnectionState(res.data.connected ? "ready" : "trilium_unavailable");
        return res.data.connected;
      }
      setConnectionState("trilium_unavailable");
      return false;
    } catch {
      setConnectionState("trilium_unavailable");
      return false;
    }
  }, []);

  const loadTopics = useCallback(
    async (refresh = false) => {
      setIsLoadingTopics(true);
      setTopicsError(null);
      try {
        const payload = {
          refresh,
          ...(activeProject ? { project: activeProject } : {}),
          ...(activeAncestor ? { ancestorNoteId: activeAncestor } : {}),
        };
        const res = await rpcRef.current.call("trilium_topics", payload);
        if (res.ok) {
          setTopics(res.data.topics);
          setConnectionState("ready");
        } else {
          setTopicsError(res.error.message);
          if (res.error.code === "TRILIUM_UNAVAILABLE") {
            setConnectionState("trilium_unavailable");
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setTopicsError(msg.slice(0, 140));
      } finally {
        setIsLoadingTopics(false);
      }
    },
    [activeProject, activeAncestor, topicMode, viewMode],
  );

  const loadProjectLabels = useCallback(async (refresh = false) => {
    try {
      const res = await rpcRef.current.call("trilium_project_labels", { refresh });
      if (res.ok) {
        setProjectLabels(res.data.labels);
      }
    } catch {
      // необязательные подсказки
    }
  }, []);

  const loadBranches = useCallback(async (refresh = false) => {
    setIsLoadingBranches(true);
    try {
      const res = await rpcRef.current.call("trilium_branches", { refresh });
      if (res.ok) {
        setBranches(res.data.branches);
      }
    } catch {
      // fallback на root в CaptureBox
    } finally {
      setIsLoadingBranches(false);
    }
  }, []);

  const executeSearch = useCallback(
    async (text: string, topicList: string[], opts?: { append?: boolean }) => {
      const append = Boolean(opts?.append);
      const seq = ++requestSeqRef.current;
      const hasFilter = text.trim().length > 0 || topicList.length > 0;
      const nextOffset = append ? offsetRef.current : 0;

      if (append) setIsLoadingMore(true);
      else setIsSearching(true);

      setSearchError(null);

      try {
        const includePreview = viewMode !== "compact";
        const res = hasFilter
          ? await rpcRef.current.call("trilium_search", {
              text,
              topics: topicList,
              topicMode,
              includePreview,
              ...(activeProject ? { project: activeProject } : {}),
              ...(activeAncestor ? { ancestorNoteId: activeAncestor } : {}),
              limit: 50,
              offset: nextOffset,
            })
          : await rpcRef.current.call("trilium_recent", {
              limit: 20,
              includePreview,
              ...(activeProject ? { project: activeProject } : {}),
              ...(activeAncestor ? { ancestorNoteId: activeAncestor } : {}),
            });

        if (seq !== requestSeqRef.current) return;

        if (!res.ok) {
          setSearchError(res.error);
          if (res.error.code === "TRILIUM_UNAVAILABLE") {
            setConnectionState("trilium_unavailable");
          }
          return;
        }

        setConnectionState("ready");
        setIsRecentMode(!hasFilter);
        setTookMs(res.data.tookMs);
        setHasMore(res.data.hasMore);

        if (append) {
          setItems((prev) => {
            const seen = new Set(prev.map((x) => x.id));
            const merged = [...prev];
            for (const item of res.data.items) {
              if (!seen.has(item.id)) merged.push(item);
            }
            return merged;
          });
          offsetRef.current = nextOffset + res.data.items.length;
        } else {
          setItems(res.data.items);
          offsetRef.current = res.data.items.length;
        }
      } catch (err) {
        if (seq !== requestSeqRef.current) return;
        setSearchError({ code: "TRILIUM_UNAVAILABLE", message: formatCaughtError(err) });
      } finally {
        if (seq === requestSeqRef.current) {
          setIsSearching(false);
          setIsLoadingMore(false);
        }
      }
    },
    [activeProject, activeAncestor, topicMode, viewMode],
  );

  // Первичная загрузка (строго один раз)
  useEffect(() => {
    void (async () => {
      const ok = await checkStatus();
      if (ok) {
        void loadProjectLabels(false);
      }
    })();
  }, [checkStatus, loadProjectLabels]);

  // Загрузка тем при готовности и при смене фильтра проекта (без дублирования)
  useEffect(() => {
    if (connectionState !== "ready") return;
    const key = `${activeAncestor || ""}::${activeProject || ""}`;
    if (lastTopicsFilterRef.current === key) return;
    lastTopicsFilterRef.current = key;
    void loadTopics(false);
  }, [activeProject, activeAncestor, connectionState, loadTopics]);

  // Автопроверка восстановления связи при недоступности
  useEffect(() => {
    if (connectionState !== "trilium_unavailable") return;
    const timer = setInterval(() => {
      void (async () => {
        const ok = await checkStatus();
        if (ok) {
          void executeSearch(queryText, selectedTopics);
          void loadTopics(true);
        }
      })();
    }, STATUS_POLL_MS);
    return () => clearInterval(timer);
  }, [connectionState, checkStatus, executeSearch, loadTopics, queryText, selectedTopics]);

  // Поиск с debounce 250мс
  useEffect(() => {
    const timer = setTimeout(() => {
      void executeSearch(queryText, selectedTopics);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [queryText, selectedTopics, executeSearch]);

  // Реакция на создание заметки из другого окна/вкладки виджета
  useRealtime(CHANGED_CHANNEL, () => {
    detailCacheRef.current.clear();
    void loadTopics(true);
    void executeSearch(queryText, selectedTopics);
  });

  const retryAll = useCallback(async () => {
    setConnectionState("connecting");
    const ok = await checkStatus();
    if (ok) {
      await Promise.all([executeSearch(queryText, selectedTopics), loadTopics(true)]);
    }
  }, [checkStatus, executeSearch, loadTopics, queryText, selectedTopics]);

  const toggleTopic = useCallback((value: string) => {
    setSelectedTopics((prev) => {
      if (prev.includes(value)) return prev.filter((t) => t !== value);
      if (prev.length >= 5) {
        showNotice(S.topicsLimitHint);
        return prev;
      }
      return [...prev, value];
    });
  }, [showNotice]);

  const clearTopics = useCallback(() => {
    setSelectedTopics([]);
  }, []);

  const loadMore = useCallback(() => {
    if (!hasMore || isLoadingMore) return;
    void executeSearch(queryText, selectedTopics, { append: true });
  }, [hasMore, isLoadingMore, executeSearch, queryText, selectedTopics]);

  const fetchNoteDetail = useCallback(
    async (noteId: string): Promise<{ ok: true; data: NoteDetailData } | { ok: false; error: RpcError }> => {
      const cached = detailCacheRef.current.get(noteId);
      if (cached) return { ok: true, data: cached };

      try {
        const res = await rpcRef.current.call("trilium_note_detail", { noteId });
        if (!res.ok) {
          if (res.error.code === "NOT_FOUND") {
            setItems((prev) => prev.filter((n) => n.id !== noteId));
            showNotice(S.noteMissing);
            void executeSearch(queryText, selectedTopics);
          } else if (res.error.code === "TRILIUM_UNAVAILABLE") {
            setConnectionState("trilium_unavailable");
          }
          return res;
        }
        detailCacheRef.current.set(noteId, res.data);
        return res;
      } catch {
        setConnectionState("trilium_unavailable");
        return { ok: false, error: { code: "TRILIUM_UNAVAILABLE", message: S.errTriliumUnavailable } };
      }
    },
    [executeSearch, queryText, selectedTopics, showNotice],
  );

  const askAgent = useCallback(
    async (
      noteId: string,
      options?: { mode?: "new" | "active"; question?: string; projectId?: string; threadId?: string },
    ) => {
      try {
        const res = await rpcRef.current.call("trilium_ask_agent", {
          noteId,
          mode: options?.mode ?? "new",
          ...(options?.question ? { question: options.question } : {}),
          ...(options?.projectId ? { projectId: options.projectId } : {}),
          ...(options?.threadId ? { threadId: options.threadId } : {}),
        });
        if (!res.ok) {
          if (res.error.code === "NOT_FOUND") {
            setItems((prev) => prev.filter((n) => n.id !== noteId));
            showNotice(S.noteMissing);
            void executeSearch(queryText, selectedTopics);
          } else {
            showNotice(res.error.message);
          }
          return res;
        }
        return res;
      } catch (err) {
        const msg = err instanceof Error ? err.message.slice(0, 120) : "";
        return {
          ok: false as const,
          error: { code: "INTERNAL" as const, message: msg ? `${S.errAgentSpawn} (${msg})` : S.errAgentSpawn },
        };
      }
    },
    [executeSearch, queryText, selectedTopics, showNotice],
  );

  const captureNote = useCallback(
    async (input: CaptureInput) => {
      try {
        const res = await rpcRef.current.call("trilium_capture", input);
        if (!res.ok) {
          if (res.error.code === "TRILIUM_UNAVAILABLE") {
            setConnectionState("trilium_unavailable");
          }
          return res;
        }
        detailCacheRef.current.clear();
        setConnectionState("ready");
        showNotice(S.captureSaved);
        await Promise.all([executeSearch(queryText, selectedTopics), loadTopics(true)]);
        return res;
      } catch {
        setConnectionState("trilium_unavailable");
        return {
          ok: false as const,
          error: { code: "TRILIUM_UNAVAILABLE" as const, message: S.errTriliumUnavailable },
        };
      }
    },
    [executeSearch, loadTopics, queryText, selectedTopics, showNotice],
  );

  const openInDesktop = useCallback(
    async (noteId: string, noteTitle: string) => {
      try {
        await navigator.clipboard.writeText(noteTitle);
      } catch {
        // буфер обмена может быть недоступен
      }
      try {
        const res = await rpcRef.current.call("trilium_open_desktop", { noteId });
        if (res.ok) {
          if (res.data.method === "activated") showNotice(S.openDesktopActivated);
          else if (res.data.method === "launched") showNotice(S.openDesktopLaunched);
          else showNotice(S.linkCopied);
          return;
        }
      } catch {
        // fallback на уведомление о копировании
      }
      showNotice(S.linkCopied);
    },
    [showNotice],
  );

  const openInBrowser = useCallback(
    async (noteId: string, noteUrl: string) => {
      try {
        const res = await rpcRef.current.call("trilium_open_browser", { noteId });
        if (res.ok && res.data.opened) {
          showNotice(S.openBrowserDone);
          return;
        }
      } catch {
        // fallback на копирование ссылки
      }
      try {
        await navigator.clipboard.writeText(noteUrl);
      } catch {
        // ignore
      }
      showNotice(S.linkCopied);
    },
    [showNotice],
  );

  return {
    connectionState,
    triliumVersion,
    baseUrl,
    queryText,
    setQueryText,
    selectedTopics,
    topicMode,
    setTopicMode,
    viewMode,
    setViewMode,
    layoutMode,
    setLayoutMode,
    toggleTopic,
    clearTopics,
    items,
    isRecentMode,
    hasMore,
    tookMs,
    isSearching,
    isLoadingMore,
    searchError,
    topics,
    isLoadingTopics,
    topicsError,
    loadTopics,
    projectLabels,
    loadProjectLabels,
    branches,
    isLoadingBranches,
    loadBranches,
    loadMore,
    retryAll,
    fetchNoteDetail,
    askAgent,
    openInDesktop,
    openInBrowser,
    captureNote,
    notice,
    showNotice,
    refreshSearch: () => executeSearch(queryText, selectedTopics),
  };
}
