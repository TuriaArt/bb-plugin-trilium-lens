import React from "react";
import { S } from "../lib/strings";
import type { FeedViewMode, TriliumNote } from "../lib/types";

interface ResultCardProps {
  note: TriliumNote;
  compact?: boolean;
  viewMode: FeedViewMode;
  onOpenPreview: (note: TriliumNote) => void;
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

export function ResultCard({
  note,
  compact = false,
  viewMode,
  onOpenPreview,
  onOpenRelation,
}: ResultCardProps) {
  const typeLabel = S.noteTypes[note.type] || note.type;
  const visibleLabels = note.labels.slice(0, compact ? 3 : viewMode === "expanded" ? 8 : 5);
  const hiddenLabelCount = Math.max(0, note.labels.length - visibleLabels.length);
  const showSnippet = viewMode !== "compact" && Boolean(note.preview);
  const showRelations = viewMode === "expanded" && note.relations.length > 0;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onOpenPreview(note);
    }
  };

  return (
    <article
      className={`tl-card tl-card-clickable tl-card-mode-${viewMode}`}
      role="button"
      tabIndex={0}
      onClick={() => onOpenPreview(note)}
      onKeyDown={handleKeyDown}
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

      {showSnippet && (
        <p
          className={`tl-card-snippet ${
            viewMode === "medium" ? "tl-card-snippet-medium" : "tl-card-snippet-expanded"
          }`}
        >
          {note.preview}
        </p>
      )}

      {showRelations && (
        <div className="tl-relations-list tl-card-relations">
          {note.relations.slice(0, 4).map((rel, idx) => (
            <button
              key={`${rel.name}-${rel.targetNoteId}-${idx}`}
              type="button"
              className="tl-relation-chip"
              onClick={(e) => {
                e.stopPropagation();
                onOpenRelation?.(rel.targetTitle || rel.targetNoteId);
              }}
            >
              <span className="tl-relation-name">~{rel.name}</span>
              <span>→ {rel.targetTitle || rel.targetNoteId}</span>
            </button>
          ))}
        </div>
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
    </article>
  );
}
