import React, { useCallback, useEffect, useRef, useState } from "react";
import * as HoverCard from "@radix-ui/react-hover-card";
import type { NoteDetailData } from "../hooks/useTrilium";
import { buildNoteUrl } from "../lib/etapi-url";
import { S } from "../lib/strings";
import type { RpcError, TriliumNote } from "../lib/types";

interface ResultCardProps {
  note: TriliumNote;
  baseUrl: string;
  compact?: boolean;
  onFetchDetail: (noteId: string) => Promise<{ ok: true; data: NoteDetailData } | { ok: false; error: RpcError }>;
  onOpenNote: (url: string, noteId: string) => void;
  onAskAgent: (noteId: string) => Promise<void>;
  onSelectTopic?: (topic: string) => void;
  onOpenRelation?: (targetTitle: string) => void;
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

export function ResultCard({
  note,
  baseUrl,
  compact = false,
  onFetchDetail,
  onOpenNote,
  onAskAgent,
  onSelectTopic,
  onOpenRelation,
}: ResultCardProps) {
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<NoteDetailData | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [asking, setAsking] = useState(false);
  const requestedRef = useRef(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);

  const loadDetailIfNeeded = useCallback(async () => {
    if (requestedRef.current || detail) return;
    requestedRef.current = true;
    setLoadingDetail(true);
    setDetailError(null);
    const res = await onFetchDetail(note.id);
    setLoadingDetail(false);
    if (res.ok) {
      setDetail(res.data);
    } else {
      requestedRef.current = false;
      setDetailError(res.error.message);
    }
  }, [detail, note.id, onFetchDetail]);

  useEffect(() => {
    if (open) {
      void loadDetailIfNeeded();
    }
  }, [open, loadDetailIfNeeded]);

  const handleOpenChange = useCallback((nextOpen: boolean) => {
    setOpen(nextOpen);
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setOpen((prev) => !prev);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
  };

  const handleCardBlur = (e: React.FocusEvent<HTMLElement>) => {
    const next = e.relatedTarget as Node | null;
    if (
      next &&
      (triggerRef.current?.contains(next) || contentRef.current?.contains(next))
    ) {
      return;
    }
    setOpen(false);
  };

  const handleAskClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (asking) return;
    setAsking(true);
    try {
      await onAskAgent(note.id);
    } finally {
      setAsking(false);
    }
  };

  const noteUrl = buildNoteUrl(baseUrl, note.id);
  const typeLabel = S.noteTypes[note.type] || note.type;
  const visibleLabels = note.labels.slice(0, compact ? 3 : 5);
  const hiddenLabelCount = Math.max(0, note.labels.length - visibleLabels.length);
  const relations = detail?.relations ?? note.relations;
  const dateLabel = formatDateRu(detail?.note.dateModified || note.dateModified);

  return (
    <HoverCard.Root
      open={open}
      onOpenChange={handleOpenChange}
      openDelay={180}
      closeDelay={140}
    >
      <HoverCard.Trigger asChild>
        <button
          ref={triggerRef}
          type="button"
          className={`tl-card ${open ? "tl-card-open" : ""}`}
          onFocus={() => setOpen(true)}
          onBlur={handleCardBlur}
          onKeyDown={handleKeyDown}
          aria-expanded={open}
          title={S.expandHint}
        >
          <div className="tl-card-head">
            <span className="tl-type-badge" title={typeLabel}>
              <span aria-hidden="true">{getTypeGlyph(note.type, note.mime)}</span>
              {!compact && <span className="tl-type-text">{typeLabel}</span>}
            </span>
            <span className="tl-card-title">{note.title}</span>
          </div>

          {note.parentPath.length > 0 && (
            <div className="tl-card-path">{note.parentPath.join(" / ")}</div>
          )}

          {visibleLabels.length > 0 && (
            <div className="tl-card-labels">
              {visibleLabels.map((lbl, idx) => {
                const labelText = lbl.value ? `#${lbl.name}=${lbl.value}` : `#${lbl.name}`;
                return (
                  <span
                    key={`${lbl.name}-${lbl.value}-${idx}`}
                    className={`tl-label-chip ${lbl.name === "topic" ? "tl-label-topic" : ""}`}
                  >
                    {labelText}
                  </span>
                );
              })}
              {hiddenLabelCount > 0 && (
                <span className="tl-label-more">+{hiddenLabelCount}</span>
              )}
            </div>
          )}
        </button>
      </HoverCard.Trigger>

      <HoverCard.Portal>
        <HoverCard.Content
          ref={contentRef}
          className="tl-popover"
          data-bb-plugin="trilium-lens"
          data-bb-plugin-root=""
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={12}
          onEscapeKeyDown={(e) => {
            e.preventDefault();
            setOpen(false);
            triggerRef.current?.focus();
          }}
          onBlur={handleCardBlur}
        >
          <div className="tl-popover-header">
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

          <div className="tl-popover-body">
            {loadingDetail ? (
              <div className="tl-muted-line">{S.previewLoading}</div>
            ) : detailError ? (
              <div className="tl-error-inline">{detailError}</div>
            ) : detail?.contentPreview ? (
              <>
                <p className="tl-preview-text">{detail.contentPreview}</p>
                {detail.truncated && (
                  <button
                    type="button"
                    className="tl-link-btn"
                    onClick={() => onOpenNote(noteUrl, note.id)}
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
                      onClick={() => onOpenRelation?.(rel.targetTitle || rel.targetNoteId)}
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
                        setOpen(false);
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

          <div className="tl-popover-footer">
            {dateLabel && (
              <span className="tl-date-label">
                {S.modifiedPrefix} {dateLabel}
              </span>
            )}
            <div className="tl-popover-actions">
              <button
                type="button"
                className="tl-btn tl-btn-secondary"
                onClick={() => onOpenNote(noteUrl, note.id)}
              >
                {S.openInTrilium}
              </button>
              <button
                type="button"
                className="tl-btn tl-btn-primary"
                onClick={(e) => void handleAskClick(e)}
                disabled={asking}
              >
                {asking ? S.askingAgent : S.askAgent}
              </button>
            </div>
          </div>
        </HoverCard.Content>
      </HoverCard.Portal>
    </HoverCard.Root>
  );
}
