import React from "react";
import { S } from "../lib/strings";
import type { Topic } from "../lib/types";

interface TopicChipsProps {
  topics: Topic[];
  selectedTopics: string[];
  isLoading: boolean;
  error?: string | null;
  onToggle: (value: string) => void;
  onClearAll: () => void;
  onRefresh: () => void;
  compact?: boolean;
}

export function TopicChips({
  topics,
  selectedTopics,
  isLoading,
  error,
  onToggle,
  onClearAll,
  onRefresh,
  compact = false,
}: TopicChipsProps) {
  const visibleTopics = compact ? topics.slice(0, 18) : topics;

  return (
    <div className="tl-topics-section" aria-label={S.topicsTitle}>
      <div className="tl-topics-header">
        <span className="tl-section-label">
          {S.topicsTitle}
          {selectedTopics.length >= 2 && (
            <span className="tl-topics-and-hint"> · {S.topicsAndHint}</span>
          )}
        </span>
        <div className="tl-topics-actions">
          {selectedTopics.length > 0 && (
            <button type="button" className="tl-link-btn" onClick={onClearAll}>
              {S.topicsClearAll}
            </button>
          )}
          <button
            type="button"
            className="tl-icon-btn"
            onClick={onRefresh}
            disabled={isLoading}
            title={S.topicsRefresh}
            aria-label={S.topicsRefresh}
          >
            ↻
          </button>
        </div>
      </div>

      {error ? (
        <div className="tl-error-inline">{error}</div>
      ) : isLoading && topics.length === 0 ? (
        <div className="tl-muted-line">{S.topicsLoading}</div>
      ) : visibleTopics.length === 0 ? (
        <div className="tl-muted-line">{S.topicsEmpty}</div>
      ) : (
        <div className="tl-chips-row">
          {visibleTopics.map((topic) => {
            const active = selectedTopics.includes(topic.value);
            return (
              <button
                key={topic.value}
                type="button"
                className={`tl-chip ${active ? "tl-chip-active" : ""}`}
                onClick={() => onToggle(topic.value)}
                aria-pressed={active}
              >
                <span className="tl-chip-text">#{topic.value}</span>
                <span className="tl-chip-count">{topic.count}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
