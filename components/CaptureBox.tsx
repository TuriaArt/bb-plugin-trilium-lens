import React, { useEffect, useState } from "react";
import { parseCaptureLabels } from "../lib/search";
import { S } from "../lib/strings";
import type { BranchOption, CaptureInput, CaptureStatus, RpcError } from "../lib/types";

interface CaptureBoxProps {
  pluginId: string;
  branches: BranchOption[];
  isLoadingBranches: boolean;
  onLoadBranches: () => void;
  defaultBranchId?: string;
  defaultProjectLabel?: string;
  onCapture: (input: CaptureInput) => Promise<{ ok: true; data: { noteId: string; title: string; url: string } } | { ok: false; error: RpcError }>;
}

export function CaptureBox({
  pluginId,
  branches,
  isLoadingBranches,
  onLoadBranches,
  defaultBranchId,
  defaultProjectLabel,
  onCapture,
}: CaptureBoxProps) {
  const storageKey = `${pluginId}:lastBranchId`;

  const [expanded, setExpanded] = useState(false);
  const [text, setText] = useState("");
  const [labelsRaw, setLabelsRaw] = useState("");
  const [parentNoteId, setParentNoteId] = useState<string>(() => {
    if (defaultBranchId) return defaultBranchId;
    try {
      return window.localStorage.getItem(storageKey) || "";
    } catch {
      return "";
    }
  });
  const [status, setStatus] = useState<CaptureStatus>("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (expanded && branches.length === 0) {
      onLoadBranches();
    }
  }, [expanded, branches.length, onLoadBranches]);

  useEffect(() => {
    if (defaultBranchId) {
      setParentNoteId(defaultBranchId);
    }
  }, [defaultBranchId]);

  useEffect(() => {
    if (expanded && defaultProjectLabel && !labelsRaw.trim()) {
      setLabelsRaw(`project=${defaultProjectLabel}`);
    }
  }, [expanded, defaultProjectLabel]);

  useEffect(() => {
    if (!parentNoteId && branches.length > 0) {
      const preferred =
        (defaultBranchId ? branches.find((b) => b.id === defaultBranchId) : undefined) ??
        branches[0];
      if (preferred) setParentNoteId(preferred.id);
    }
  }, [branches, parentNoteId, defaultBranchId]);

  const handleBranchChange = (nextId: string) => {
    setParentNoteId(nextId);
    try {
      window.localStorage.setItem(storageKey, nextId);
    } catch {
      // ignore storage quota errors
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) {
      setStatus("error");
      setErrorMsg(S.errValidationText);
      return;
    }

    const branchId = parentNoteId || "root";
    const labels = parseCaptureLabels(labelsRaw);

    setStatus("saving");
    setErrorMsg(null);

    const res = await onCapture({
      text: trimmed,
      parentNoteId: branchId,
      labels,
    });

    if (!res.ok) {
      // Инвариант: текст НЕ теряется при ошибке
      setStatus("error");
      setErrorMsg(`${res.error.message} ${S.captureErrorKeepText}`);
      return;
    }

    setStatus("saved");
    setText("");
    setLabelsRaw("");
    try {
      window.localStorage.setItem(storageKey, branchId);
    } catch {
      // ignore
    }
    setTimeout(() => {
      setStatus((prev) => (prev === "saved" ? "idle" : prev));
    }, 2500);
  };

  return (
    <div className="tl-capture-section">
      <button
        type="button"
        className="tl-capture-toggle"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
      >
        <span>{expanded ? "−" : "+"} {S.captureToggle}</span>
        <span className="tl-capture-toggle-hint">
          {expanded ? S.captureCollapse : ""}
        </span>
      </button>

      {expanded && (
        <form className="tl-capture-form" onSubmit={(e) => void handleSubmit(e)}>
          <textarea
            className="tl-capture-textarea"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (status === "error") setStatus("idle");
            }}
            placeholder={S.capturePlaceholder}
            rows={3}
            maxLength={10_000}
            disabled={status === "saving"}
          />

          <div className="tl-capture-fields">
            <label className="tl-field">
              <span className="tl-field-label">{S.captureBranchLabel}</span>
              <select
                className="tl-select"
                value={parentNoteId || "root"}
                onChange={(e) => handleBranchChange(e.target.value)}
                disabled={status === "saving"}
              >
                {isLoadingBranches && branches.length === 0 && (
                  <option value={parentNoteId || "root"}>{S.captureBranchLoading}</option>
                )}
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.parentPath.length > 0 ? `${b.parentPath.join(" / ")} / ${b.title}` : b.title}
                  </option>
                ))}
                <option value="root">{S.captureBranchEmpty}</option>
              </select>
            </label>

            <label className="tl-field">
              <span className="tl-field-label">{S.captureLabelsLabel}</span>
              <input
                type="text"
                className="tl-text-input"
                value={labelsRaw}
                onChange={(e) => setLabelsRaw(e.target.value)}
                placeholder={S.captureLabelsPlaceholder}
                disabled={status === "saving"}
              />
            </label>
          </div>

          {status === "error" && errorMsg && (
            <div className="tl-error-inline" role="alert">
              {errorMsg}
            </div>
          )}
          {status === "saved" && (
            <div className="tl-success-inline" role="status">
              {S.captureSaved}
            </div>
          )}

          <div className="tl-capture-actions">
            <button
              type="submit"
              className="tl-btn tl-btn-primary"
              disabled={status === "saving" || text.trim().length === 0}
            >
              {status === "saving" ? S.captureSaving : S.captureSave}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
