import React from "react";
import { S } from "../lib/strings";
import type { WidgetConnectionState } from "../lib/types";

interface SearchBarProps {
  value: string;
  onChange: (value: string) => void;
  connectionState: WidgetConnectionState;
  triliumVersion?: string;
  isSearching: boolean;
  onRetry: () => void;
  compact?: boolean;
}

export function SearchBar({
  value,
  onChange,
  connectionState,
  triliumVersion,
  isSearching,
  onRetry,
  compact = false,
}: SearchBarProps) {
  const isOffline = connectionState === "trilium_unavailable";
  const isConnecting = connectionState === "connecting";

  const statusText = isOffline
    ? S.statusOffline
    : isConnecting
      ? S.statusConnecting
      : triliumVersion
        ? `${S.statusConnected} (${S.statusVersionPrefix}${triliumVersion})`
        : S.statusConnected;

  return (
    <div className="tl-search-section">
      <div className="tl-status-row">
        <span
          className={`tl-status-pill ${
            isOffline ? "tl-status-offline" : isConnecting ? "tl-status-connecting" : "tl-status-ready"
          }`}
          role="status"
          aria-live="polite"
        >
          <span className="tl-status-dot" aria-hidden="true" />
          <span className="tl-status-label">{statusText}</span>
        </span>

        {isOffline && (
          <button type="button" className="tl-link-btn" onClick={onRetry}>
            {S.statusRetry}
          </button>
        )}
      </div>

      <div className="tl-search-input-wrap">
        <span className="tl-search-icon" aria-hidden="true">
          ⌕
        </span>
        <input
          type="search"
          className={`tl-search-input ${compact ? "tl-search-input-compact" : ""}`}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={S.searchPlaceholder}
          aria-label={S.searchAriaLabel}
          spellCheck={false}
          autoComplete="off"
        />
        {isSearching && (
          <span className="tl-spinner" aria-label={S.searchLoading} />
        )}
        {value.length > 0 && (
          <button
            type="button"
            className="tl-clear-btn"
            onClick={() => onChange("")}
            aria-label={S.searchClear}
            title={S.searchClear}
          >
            ✕
          </button>
        )}
      </div>
    </div>
  );
}
