import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { NoteDetailData } from "../hooks/useTrilium";
import { buildNoteUrl } from "../lib/etapi-url";
import { S } from "../lib/strings";
import type { RpcError, TriliumNote } from "../lib/types";

interface NotePreviewModalProps {
  note: TriliumNote;
  baseUrl: string;
  pluginId: string;
  onClose: () => void;
  onFetchDetail: (
    noteId: string,
  ) => Promise<{ ok: true; data: NoteDetailData } | { ok: false; error: RpcError }>;
  onOpenDesktop: (noteId: string, noteTitle: string) => void;
  onOpenBrowser: (noteId: string, url: string) => void;
  onOpenInPanel: (url: string, noteId: string) => void;
  onAskAgent: (noteId: string, mode: "new" | "active") => Promise<string | null>;
  onSelectTopic?: (topic: string) => void;
  onOpenRelation?: (targetTitle: string) => void;
}

type ResizeDir = "n" | "s" | "e" | "w" | "se" | "sw" | "ne" | "nw";

const DEFAULT_WIDTH = 520;
const DEFAULT_HEIGHT = 440;
const MIN_WIDTH = 320;
const MIN_HEIGHT = 240;

function readSavedSize(storageKey: string): { width: number; height: number } {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return { width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT };
    const parsed = JSON.parse(raw) as { width?: number; height?: number };
    return {
      width: Number.isFinite(parsed.width) ? Math.max(MIN_WIDTH, Number(parsed.width)) : DEFAULT_WIDTH,
      height: Number.isFinite(parsed.height) ? Math.max(MIN_HEIGHT, Number(parsed.height)) : DEFAULT_HEIGHT,
    };
  } catch {
    return { width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT };
  }
}

function clampSize(w: number, h: number): { width: number; height: number } {
  const maxW = Math.max(MIN_WIDTH, window.innerWidth - 32);
  const maxH = Math.max(MIN_HEIGHT, window.innerHeight - 32);
  return {
    width: Math.min(maxW, Math.max(MIN_WIDTH, Math.round(w))),
    height: Math.min(maxH, Math.max(MIN_HEIGHT, Math.round(h))),
  };
}

function getTypeGlyph(type: string, mime: string): string {
  if (type === "book") return "▤";
  if (type === "code") return mime === "text/markdown" ? "◫" : "⌘";
  if (type === "search") return "⌕";
  if (type === "relationMap" || type === "mindMap") return "◈";
  if (type === "image") return "▧";
  if (type === "file") return "◰";
  if (type === "mermaid") return "◇";
  return "¶";
}

function formatDateRu(iso: string): string {
  if (!iso) return "";
  const normalized = iso.includes("T") ? iso : iso.replace(" ", "T");
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
  try {
    return d.toLocaleString("ru-RU", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso.slice(0, 16);
  }
}

export function NotePreviewModal({
  note,
  baseUrl,
  pluginId,
  onClose,
  onFetchDetail,
  onOpenDesktop,
  onOpenBrowser,
  onOpenInPanel,
  onAskAgent,
  onSelectTopic,
  onOpenRelation,
}: NotePreviewModalProps) {
  const sizeKey = `${pluginId}:previewSize`;
  const [size, setSize] = useState<{ width: number; height: number }>(() =>
    clampSize(readSavedSize(sizeKey).width, readSavedSize(sizeKey).height),
  );
  const [detail, setDetail] = useState<NoteDetailData | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [askingMode, setAskingMode] = useState<"new" | "active" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [resizing, setResizing] = useState(false);
  const sizeRef = useRef(size);
  sizeRef.current = size;

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setDetail(null);
    setDetailError(null);
    void (async () => {
      const res = await onFetchDetail(note.id);
      if (!alive) return;
      setLoading(false);
      if (res.ok) setDetail(res.data);
      else setDetailError(res.error.message);
    })();
    return () => {
      alive = false;
    };
  }, [note.id, onFetchDetail]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    const onWindowResize = () => {
      setSize((prev) => clampSize(prev.width, prev.height));
    };
    window.addEventListener("resize", onWindowResize);
    return () => window.removeEventListener("resize", onWindowResize);
  }, []);

  const startResize = (dir: ResizeDir) => (ev: React.PointerEvent<HTMLDivElement>) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();

    const startX = ev.clientX;
    const startY = ev.clientY;
    const startW = sizeRef.current.width;
    const startH = sizeRef.current.height;
    setResizing(true);

    const onMove = (moveEv: PointerEvent) => {
      const dx = moveEv.clientX - startX;
      const dy = moveEv.clientY - startY;
      // Панель центрирована, поэтому тянуть за ребро меняет размер симметрично в 2 раза
      let nextW = startW;
      let nextH = startH;
      if (dir.includes("e")) nextW = startW + dx * 2;
      if (dir.includes("w")) nextW = startW - dx * 2;
      if (dir.includes("s")) nextH = startH + dy * 2;
      if (dir.includes("n")) nextH = startH - dy * 2;
      setSize(clampSize(nextW, nextH));
    };

    const onUp = () => {
      setResizing(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      try {
        window.localStorage.setItem(sizeKey, JSON.stringify(sizeRef.current));
      } catch {
        // ignore storage errors
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const handleAsk = async (mode: "new" | "active") => {
    if (askingMode) return;
    setAskingMode(mode);
    setActionError(null);
    try {
      const err = await onAskAgent(note.id, mode);
      if (err) {
        setActionError(err);
      } else {
        onClose();
      }
    } finally {
      setAskingMode(null);
    }
  };

  const noteUrl = buildNoteUrl(baseUrl, note.id);
  const typeLabel = S.noteTypes[note.type] || note.type;
  const relations = detail?.relations ?? note.relations;
  const dateLabel = formatDateRu(detail?.note.dateModified || note.dateModified);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="tl-modal-backdrop"
      data-bb-plugin={pluginId}
      data-bb-plugin-root=""
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`tl-modal-panel ${resizing ? "tl-modal-resizing" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={note.title}
        style={{ width: `${size.width}px`, height: `${size.height}px` }}
      >
        {/* Хэндлы изменения размера по всем рёбрам и углам */}
        <div className="tl-resize-edge tl-resize-n" onPointerDown={startResize("n")} title={S.resizeHint} />
        <div className="tl-resize-edge tl-resize-s" onPointerDown={startResize("s")} title={S.resizeHint} />
        <div className="tl-resize-edge tl-resize-e" onPointerDown={startResize("e")} title={S.resizeHint} />
        <div className="tl-resize-edge tl-resize-w" onPointerDown={startResize("w")} title={S.resizeHint} />
        <div className="tl-resize-corner tl-resize-se" onPointerDown={startResize("se")} title={S.resizeHint} />
        <div className="tl-resize-corner tl-resize-sw" onPointerDown={startResize("sw")} title={S.resizeHint} />
        <div className="tl-resize-corner tl-resize-ne" onPointerDown={startResize("ne")} title={S.resizeHint} />
        <div className="tl-resize-corner tl-resize-nw" onPointerDown={startResize("nw")} title={S.resizeHint} />

        {/* Фиксированная шапка */}
        <div className="tl-modal-header">
          <div className="tl-modal-header-main">
            <div className="tl-popover-title-row">
              <span className="tl-type-badge">
                <span aria-hidden="true">{getTypeGlyph(note.type, note.mime)}</span>
                <span className="tl-type-text">{typeLabel}</span>
              </span>
              <span className="tl-popover-title">{note.title}</span>
            </div>
            {note.parentPath.length > 0 && (
              <div className="tl-card-path">{note.parentPath.join(" / ")}</div>
            )}
          </div>
          <button
            type="button"
            className="tl-icon-btn tl-modal-close"
            onClick={onClose}
            aria-label={S.closePreview}
            title={S.closePreview}
          >
            ✕
          </button>
        </div>

        {/* Единственная прокручиваемая область — содержимое заметки */}
        <div className="tl-modal-body">
          {loading ? (
            <div className="tl-muted-line">{S.previewLoading}</div>
          ) : detailError ? (
            <div className="tl-error-inline">{detailError}</div>
          ) : detail?.contentPreview ? (
            <>
              <p className="tl-modal-preview-text">{detail.contentPreview}</p>
              {detail.truncated && (
                <button
                  type="button"
                  className="tl-link-btn"
                  onClick={() => onOpenBrowser(note.id, noteUrl)}
                >
                  {S.previewTruncatedHint} →
                </button>
              )}
            </>
          ) : (
            <div className="tl-muted-line">{S.previewEmpty}</div>
          )}

          {relations.length > 0 && (
            <div className="tl-relations-block">
              <div className="tl-section-label">{S.relationsTitle}</div>
              <div className="tl-relations-list">
                {relations.map((rel, idx) => (
                  <button
                    key={`${rel.name}-${rel.targetNoteId}-${idx}`}
                    type="button"
                    className="tl-relation-chip"
                    onClick={() => {
                      onOpenRelation?.(rel.targetTitle || rel.targetNoteId);
                      onClose();
                    }}
                    title={`~${rel.name} → ${rel.targetTitle || rel.targetNoteId}`}
                  >
                    <span className="tl-relation-name">~{rel.name}</span>
                    <span>→ {rel.targetTitle || rel.targetNoteId}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {note.labels.length > 0 && (
            <div className="tl-card-labels tl-popover-labels">
              {note.labels.map((lbl, idx) => {
                const isTopic = lbl.name === "topic" && lbl.value;
                const txt = lbl.value ? `#${lbl.name}=${lbl.value}` : `#${lbl.name}`;
                return isTopic && onSelectTopic ? (
                  <button
                    key={`${lbl.name}-${lbl.value}-${idx}`}
                    type="button"
                    className="tl-label-chip tl-label-topic tl-label-clickable"
                    onClick={() => {
                      onSelectTopic(lbl.value);
                      onClose();
                    }}
                  >
                    {txt}
                  </button>
                ) : (
                  <span key={`${lbl.name}-${lbl.value}-${idx}`} className="tl-label-chip">
                    {txt}
                  </span>
                );
              })}
            </div>
          )}
        </div>

        {/* Фиксированный футер — кнопки никогда не обрезаются */}
        <div className="tl-modal-footer">
          {actionError && (
            <div className="tl-error-inline tl-modal-action-error" role="alert">
              {actionError}
            </div>
          )}
          {dateLabel ? (
            <span className="tl-date-label">
              {S.modifiedPrefix} {dateLabel}
            </span>
          ) : (
            <span />
          )}
          <div className="tl-popover-actions">
            <button
              type="button"
              className="tl-btn tl-btn-secondary"
              onClick={() => onOpenInPanel(noteUrl, note.id)}
              title="Открыть во встроенной боковой панели BB"
            >
              {S.openInPanel}
            </button>
            <button
              type="button"
              className="tl-btn tl-btn-secondary"
              onClick={() => onOpenBrowser(note.id, noteUrl)}
              title="Открыть эту заметку в обычном браузере во весь экран"
            >
              {S.openInBrowser}
            </button>
            <button
              type="button"
              className="tl-btn tl-btn-secondary"
              onClick={() => onOpenDesktop(note.id, note.title)}
              title="Вывести окно Trilium и скопировать заголовок для Ctrl+K"
            >
              {S.openInTrilium}
            </button>
            <button
              type="button"
              className="tl-btn tl-btn-secondary"
              onClick={() => void handleAsk("active")}
              disabled={askingMode !== null}
              title="Отправить заметку в текущий / последний активный чат BB"
            >
              {askingMode === "active" ? S.askingAgent : S.askAgentActive}
            </button>
            <button
              type="button"
              className="tl-btn tl-btn-primary"
              onClick={() => void handleAsk("new")}
              disabled={askingMode !== null}
              title="Создать новый чат BB с этой заметкой"
            >
              {askingMode === "new" ? S.askingAgent : S.askAgentNew}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
