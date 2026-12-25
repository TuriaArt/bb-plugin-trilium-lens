import "./app.css";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  definePluginApp,
  experimental_usePluginId,
  useBbContext,
  useBbNavigate,
  useSdk,
} from "@get-bb/plugin-sdk/app";
import { CaptureBox } from "./components/CaptureBox";
import { NotePreviewModal } from "./components/NotePreviewModal";
import { ProjectScopeBar } from "./components/ProjectScopeBar";
import { ResultCard } from "./components/ResultCard";
import { SearchBar } from "./components/SearchBar";
import { TopicChips } from "./components/TopicChips";
import { useTrilium } from "./hooks/useTrilium";
import { S } from "./lib/strings";
import type { BranchOption, ProjectBinding, Topic, TriliumNote } from "./lib/types";

function readSavedBinding(storageKey: string): ProjectBinding | null {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ProjectBinding>;
    return {
      scopeMode: parsed.scopeMode === "all" ? "all" : "project",
      projectLabel: typeof parsed.projectLabel === "string" ? parsed.projectLabel : "",
      ancestorNoteId: typeof parsed.ancestorNoteId === "string" ? parsed.ancestorNoteId : "",
    };
  } catch {
    return null;
  }
}

function writeSavedBinding(storageKey: string, value: ProjectBinding | null): void {
  try {
    if (value === null) window.localStorage.removeItem(storageKey);
    else window.localStorage.setItem(storageKey, JSON.stringify(value));
  } catch {
    // ignore storage errors
  }
}

function findAutoMatch(
  projectName: string,
  branches: BranchOption[],
  projectLabels: Topic[],
): { ancestorNoteId: string; projectLabel: string } {
  const clean = projectName.trim().toLowerCase();
  if (!clean || clean === "personal") return { ancestorNoteId: "", projectLabel: "" };

  // 1) Предпочитаем совпадение по папке (ветке), чтобы показывать все заметки из неё
  const exactBranch = branches.find((b) => b.title.trim().toLowerCase() === clean);
  const prefixBranch =
    exactBranch ??
    branches.find((b) => {
      const t = b.title.trim().toLowerCase();
      return t.startsWith(`${clean} `) || t.startsWith(`${clean}(`) || t.startsWith(`${clean}—`);
    });
  if (prefixBranch) {
    return { ancestorNoteId: prefixBranch.id, projectLabel: "" };
  }

  // 2) Иначе ищем точное совпадение по метке #project
  const exactLabel = projectLabels.find((l) => l.value.trim().toLowerCase() === clean);
  if (exactLabel) {
    return { ancestorNoteId: "", projectLabel: exactLabel.value };
  }

  return { ancestorNoteId: "", projectLabel: "" };
}

function TriliumLensView({
  compact = false,
  projectId: propProjectId,
}: {
  compact?: boolean;
  projectId?: string;
}) {
  const pluginId = experimental_usePluginId();
  const bbContext = useBbContext();
  const sdk = useSdk();
  const navigate = useBbNavigate();

  const projectId = propProjectId || bbContext.projectId || "";
  const bindingKey = projectId ? `${pluginId}:projectBinding:${projectId}` : "";

  const [projectName, setProjectName] = useState("");
  const [manualBinding, setManualBinding] = useState<ProjectBinding | null>(() =>
    bindingKey ? readSavedBinding(bindingKey) : null,
  );
  const [scopeConfigOpen, setScopeConfigOpen] = useState(false);
  const [previewNote, setPreviewNote] = useState<TriliumNote | null>(null);

  // Перечитываем привязку при смене проекта
  useEffect(() => {
    setManualBinding(bindingKey ? readSavedBinding(bindingKey) : null);
    setProjectName("");
    setScopeConfigOpen(false);
  }, [bindingKey]);

  // Узнаём имя текущего проекта BB через SDK
  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    void (async () => {
      try {
        const proj = await sdk.projects.get({ projectId });
        if (!cancelled && proj?.name) {
          setProjectName(proj.name);
        }
      } catch {
        // Если недоступно, пользователь сможет задать привязку вручную через ⚙
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId, sdk]);

  // Сначала держим базовые списки (ветки и метки #project) через первый проход с вычисленным фильтром
  const [cachedMeta, setCachedMeta] = useState<{
    branches: BranchOption[];
    projectLabels: Topic[];
  }>({ branches: [], projectLabels: [] });

  const autoMatch = useMemo(
    () => findAutoMatch(projectName, cachedMeta.branches, cachedMeta.projectLabels),
    [projectName, cachedMeta.branches, cachedMeta.projectLabels],
  );

  const hasManualTarget = Boolean(
    manualBinding && (manualBinding.ancestorNoteId || manualBinding.projectLabel),
  );
  const scopeMode: "project" | "all" = projectId
    ? manualBinding?.scopeMode ?? "project"
    : "all";
  const effectiveAncestorId =
    scopeMode === "project"
      ? hasManualTarget
        ? manualBinding!.ancestorNoteId
        : autoMatch.ancestorNoteId
      : "";
  const effectiveProjectLabel =
    scopeMode === "project"
      ? hasManualTarget
        ? manualBinding!.projectLabel
        : autoMatch.projectLabel
      : "";

  const isAutoMatched =
    scopeMode === "project" &&
    !hasManualTarget &&
    Boolean(effectiveAncestorId || effectiveProjectLabel);

  const projectFilter = useMemo(
    () =>
      effectiveAncestorId || effectiveProjectLabel
        ? {
            ancestorNoteId: effectiveAncestorId || undefined,
            project: effectiveProjectLabel || undefined,
          }
        : undefined,
    [effectiveAncestorId, effectiveProjectLabel],
  );

  const trilium = useTrilium(projectFilter);

  // Подгружаем список веток при появлении projectId, чтобы автоподбор сработал сразу
  useEffect(() => {
    if (projectId && trilium.connectionState === "ready" && trilium.branches.length === 0) {
      void trilium.loadBranches(false);
    }
  }, [projectId, trilium.connectionState, trilium.branches.length, trilium.loadBranches]);

  useEffect(() => {
    if (
      trilium.branches !== cachedMeta.branches ||
      trilium.projectLabels !== cachedMeta.projectLabels
    ) {
      setCachedMeta({
        branches: trilium.branches,
        projectLabels: trilium.projectLabels,
      });
    }
  }, [trilium.branches, trilium.projectLabels, cachedMeta]);

  const effectiveBranchTitle = useMemo(() => {
    if (!effectiveAncestorId) return "";
    const found = trilium.branches.find((b) => b.id === effectiveAncestorId);
    return found?.title || effectiveAncestorId;
  }, [effectiveAncestorId, trilium.branches]);

  const currentBinding: ProjectBinding = {
    scopeMode,
    ancestorNoteId: effectiveAncestorId,
    projectLabel: effectiveProjectLabel,
  };

  const handleChangeMode = useCallback(
    (nextMode: "project" | "all") => {
      if (!bindingKey) return;
      const next: ProjectBinding = {
        scopeMode: nextMode,
        ancestorNoteId: manualBinding?.ancestorNoteId ?? "",
        projectLabel: manualBinding?.projectLabel ?? "",
      };
      setManualBinding(next);
      writeSavedBinding(bindingKey, next);
    },
    [bindingKey, manualBinding],
  );

  const handleSaveBinding = useCallback(
    (draft: { ancestorNoteId: string; projectLabel: string }) => {
      if (!bindingKey) return;
      const next: ProjectBinding = {
        scopeMode: "project",
        ancestorNoteId: draft.ancestorNoteId,
        projectLabel: draft.projectLabel,
      };
      setManualBinding(next);
      writeSavedBinding(bindingKey, next);
    },
    [bindingKey],
  );

  const handleResetAuto = useCallback(() => {
    if (!bindingKey) return;
    setManualBinding(null);
    writeSavedBinding(bindingKey, null);
  }, [bindingKey]);

  const handleRequestScopeMetadata = useCallback(() => {
    if (trilium.branches.length === 0) void trilium.loadBranches(false);
    void trilium.loadProjectLabels(false);
  }, [trilium]);

  const handleOpenInPanel = useCallback(
    async (url: string) => {
      const opened = navigate.openUrl(url);
      try {
        await navigator.clipboard.writeText(url);
        if (!opened) {
          trilium.showNotice(S.linkCopied);
        }
      } catch {
        // буфер обмена может быть недоступен в некоторых контекстах
      }
    },
    [navigate, trilium],
  );

  const handleOpenDesktop = useCallback(
    async (noteId: string, noteTitle: string) => {
      await trilium.openInDesktop(noteId, noteTitle);
    },
    [trilium],
  );

  const handleOpenBrowser = useCallback(
    async (noteId: string, url: string) => {
      await trilium.openInBrowser(noteId, url);
    },
    [trilium],
  );

  const handleAskAgent = useCallback(
    async (noteId: string, mode: "new" | "active"): Promise<string | null> => {
      const res = await trilium.askAgent(noteId, {
        mode,
        projectId: projectId || undefined,
        threadId: bbContext.threadId || undefined,
      });
      if (!res.ok) {
        return res.error.message;
      }
      if (res.data.threadId) {
        navigate.toThread(res.data.threadId);
      }
      return null;
    },
    [navigate, trilium, projectId, bbContext.threadId],
  );

  const handleOpenRelation = useCallback(
    (targetTitle: string) => {
      trilium.setQueryText(targetTitle);
    },
    [trilium],
  );

  const isFilteredByProject = Boolean(effectiveAncestorId || effectiveProjectLabel);

  return (
    <div
      className={`tl-root ${compact ? "tl-root-compact" : "tl-root-full"}`}
      data-bb-plugin={pluginId}
      data-bb-plugin-root=""
    >
      {!compact && (
        <div className="tl-header">
          <span className="tl-subtitle">{S.appSubtitle}</span>
        </div>
      )}

      {projectId && (
        <ProjectScopeBar
          projectName={projectName}
          binding={currentBinding}
          isAutoMatched={isAutoMatched}
          effectiveBranchTitle={effectiveBranchTitle}
          effectiveProjectLabel={effectiveProjectLabel}
          branches={trilium.branches}
          projectLabels={trilium.projectLabels}
          isOpenConfig={scopeConfigOpen}
          onToggleConfig={setScopeConfigOpen}
          onRequestMetadata={handleRequestScopeMetadata}
          onChangeMode={handleChangeMode}
          onSaveBinding={handleSaveBinding}
          onResetAuto={handleResetAuto}
        />
      )}

      <SearchBar
        value={trilium.queryText}
        onChange={trilium.setQueryText}
        connectionState={trilium.connectionState}
        triliumVersion={trilium.triliumVersion}
        isSearching={trilium.isSearching}
        onRetry={() => void trilium.retryAll()}
        compact={compact}
      />

      <TopicChips
        topics={trilium.topics}
        selectedTopics={trilium.selectedTopics}
        topicMode={trilium.topicMode}
        onChangeTopicMode={trilium.setTopicMode}
        isLoading={trilium.isLoadingTopics}
        error={trilium.topicsError}
        onToggle={trilium.toggleTopic}
        onClearAll={trilium.clearTopics}
        onRefresh={() => void trilium.loadTopics(true)}
        compact={compact}
      />

      {trilium.notice && (
        <div className="tl-notice" role="status" aria-live="polite">
          {trilium.notice}
        </div>
      )}

      {trilium.searchError && (
        <div className="tl-error-inline" role="alert">
          {trilium.searchError.message}
        </div>
      )}

      <div className="tl-results-meta">
        <span>
          {trilium.isRecentMode
            ? S.searchRecentTitle
            : S.searchResultsCount(trilium.items.length)}
        </span>
        <div className="tl-results-meta-right">
          {!compact && (
            <div className="tl-mode-toggle" role="group" aria-label="Количество колонок">
              <button
                type="button"
                className={`tl-mode-btn ${trilium.layoutMode === "list" ? "tl-mode-btn-active" : ""}`}
                onClick={() => trilium.setLayoutMode("list")}
                aria-pressed={trilium.layoutMode === "list"}
                title={S.layoutListTitle}
              >
                {S.layoutList}
              </button>
              <button
                type="button"
                className={`tl-mode-btn ${trilium.layoutMode === "cols2" ? "tl-mode-btn-active" : ""}`}
                onClick={() => trilium.setLayoutMode("cols2")}
                aria-pressed={trilium.layoutMode === "cols2"}
                title={S.layoutCols2Title}
              >
                {S.layoutCols2}
              </button>
              <button
                type="button"
                className={`tl-mode-btn ${trilium.layoutMode === "grid" ? "tl-mode-btn-active" : ""}`}
                onClick={() => trilium.setLayoutMode("grid")}
                aria-pressed={trilium.layoutMode === "grid"}
                title={S.layoutGridTitle}
              >
                {S.layoutGrid}
              </button>
            </div>
          )}
          <div className="tl-mode-toggle" role="group" aria-label="Вид ленты">
            <button
              type="button"
              className={`tl-mode-btn ${trilium.viewMode === "compact" ? "tl-mode-btn-active" : ""}`}
              onClick={() => trilium.setViewMode("compact")}
              aria-pressed={trilium.viewMode === "compact"}
              title={S.viewCompactTitle}
            >
              {S.viewCompact}
            </button>
            <button
              type="button"
              className={`tl-mode-btn ${trilium.viewMode === "medium" ? "tl-mode-btn-active" : ""}`}
              onClick={() => trilium.setViewMode("medium")}
              aria-pressed={trilium.viewMode === "medium"}
              title={S.viewMediumTitle}
            >
              {S.viewMedium}
            </button>
            <button
              type="button"
              className={`tl-mode-btn ${trilium.viewMode === "expanded" ? "tl-mode-btn-active" : ""}`}
              onClick={() => trilium.setViewMode("expanded")}
              aria-pressed={trilium.viewMode === "expanded"}
              title={S.viewExpandedTitle}
            >
              {S.viewExpanded}
            </button>
          </div>
          {trilium.tookMs !== null && !trilium.isSearching && (
            <span>{trilium.tookMs} мс</span>
          )}
        </div>
      </div>

      <div
        className={`tl-results-list ${
          compact ? "tl-layout-list" : `tl-layout-${trilium.layoutMode}`
        }`}
        role="list"
      >
        {trilium.items.length === 0 && !trilium.isSearching && !trilium.searchError ? (
          <div className="tl-empty-state">
            <div className="tl-empty-title">
              {isFilteredByProject ? S.scopeProjectEmptyTitle : S.searchEmptyTitle}
            </div>
            <div className="tl-muted-line">
              {isFilteredByProject ? S.scopeProjectEmptyHint : S.searchEmptyHint}
            </div>
            {isFilteredByProject && (
              <div className="tl-empty-actions">
                <button
                  type="button"
                  className="tl-btn tl-btn-secondary"
                  onClick={() => handleChangeMode("all")}
                >
                  {S.scopeShowAllBtn}
                </button>
                <button
                  type="button"
                  className="tl-btn tl-btn-secondary"
                  onClick={() => setScopeConfigOpen(true)}
                >
                  {S.scopeConfigureBtn}
                </button>
              </div>
            )}
          </div>
        ) : (
          trilium.items.map((note) => (
            <div key={note.id} role="listitem">
              <ResultCard
                note={note}
                compact={compact}
                viewMode={trilium.viewMode}
                onOpenPreview={setPreviewNote}
                onOpenRelation={handleOpenRelation}
              />
            </div>
          ))
        )}

        {trilium.hasMore && (
          <button
            type="button"
            className="tl-btn tl-btn-secondary tl-load-more-btn"
            onClick={trilium.loadMore}
            disabled={trilium.isLoadingMore}
          >
            {trilium.isLoadingMore ? S.searchLoadingMore : S.searchLoadMore}
          </button>
        )}
      </div>

      <CaptureBox
        pluginId={pluginId}
        branches={trilium.branches}
        isLoadingBranches={trilium.isLoadingBranches}
        onLoadBranches={() => void trilium.loadBranches(false)}
        defaultBranchId={effectiveAncestorId || undefined}
        defaultProjectLabel={effectiveProjectLabel || undefined}
        onCapture={trilium.captureNote}
      />

      {previewNote && (
        <NotePreviewModal
          note={previewNote}
          baseUrl={trilium.baseUrl}
          pluginId={pluginId}
          onClose={() => setPreviewNote(null)}
          onFetchDetail={trilium.fetchNoteDetail}
          onOpenDesktop={(noteId, noteTitle) => void handleOpenDesktop(noteId, noteTitle)}
          onOpenBrowser={(noteId, url) => void handleOpenBrowser(noteId, url)}
          onOpenInPanel={(url) => void handleOpenInPanel(url)}
          onAskAgent={handleAskAgent}
          onSelectTopic={(t) => {
            if (!trilium.selectedTopics.includes(t)) {
              trilium.toggleTopic(t);
            }
          }}
          onOpenRelation={handleOpenRelation}
        />
      )}
    </div>
  );
}

export default definePluginApp((app) => {
  app.slots.navPanel({
    id: "trilium-lens",
    title: S.appTitle,
    icon: "Search",
    path: "trilium-lens",
    component: () => <TriliumLensView />,
  });

  const slotsAny = app.slots as unknown as {
    bentoWidget?: (reg: Record<string, unknown>) => void;
  };
  if (typeof slotsAny.bentoWidget === "function") {
    slotsAny.bentoWidget({
      id: "trilium-lens-widget",
      title: S.appTitle,
      description:
        "Поиск по базе Trilium Notes с фильтром по текущему проекту, раскрывающимися карточками, чипами тем #topic и быстрым захватом мыслей.",
      icon: "Search",
      scopes: ["office", "project"],
      sizes: [
        [2, 2],
        [3, 3],
        [4, 3],
        [4, 4],
        [6, 4],
      ],
      minCols: 2,
      minRows: 2,
      mobilePriority: 2,
      mobileSize: [2, 3],
      render: (props: { projectId?: string }) => (
        <TriliumLensView compact projectId={props?.projectId} />
      ),
    });
  }
});
