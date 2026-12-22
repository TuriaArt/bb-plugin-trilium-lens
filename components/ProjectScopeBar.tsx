import React, { useEffect, useState } from "react";
import { S } from "../lib/strings";
import type { BranchOption, ProjectBinding, Topic } from "../lib/types";

interface ProjectScopeBarProps {
  projectName: string;
  binding: ProjectBinding;
  isAutoMatched: boolean;
  effectiveBranchTitle: string;
  effectiveProjectLabel: string;
  branches: BranchOption[];
  projectLabels: Topic[];
  isOpenConfig: boolean;
  onToggleConfig: (open: boolean) => void;
  onRequestMetadata: () => void;
  onChangeMode: (mode: "project" | "all") => void;
  onSaveBinding: (next: { ancestorNoteId: string; projectLabel: string }) => void;
  onResetAuto: () => void;
}

export function ProjectScopeBar({
  projectName,
  binding,
  isAutoMatched,
  effectiveBranchTitle,
  effectiveProjectLabel,
  branches,
  projectLabels,
  isOpenConfig,
  onToggleConfig,
  onRequestMetadata,
  onChangeMode,
  onSaveBinding,
  onResetAuto,
}: ProjectScopeBarProps) {
  const [draftBranchId, setDraftBranchId] = useState(binding.ancestorNoteId);
  const [draftProjectLabel, setDraftProjectLabel] = useState(binding.projectLabel);

  useEffect(() => {
    if (isOpenConfig) {
      setDraftBranchId(binding.ancestorNoteId);
      setDraftProjectLabel(binding.projectLabel);
      onRequestMetadata();
    }
  }, [isOpenConfig, binding.ancestorNoteId, binding.projectLabel, onRequestMetadata]);

  const badgeParts: string[] = [];
  if (effectiveBranchTitle) badgeParts.push(effectiveBranchTitle);
  if (effectiveProjectLabel) badgeParts.push(`#project=${effectiveProjectLabel}`);
  const activeHint = badgeParts.join(" · ");

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveBinding({
      ancestorNoteId: draftBranchId.trim(),
      projectLabel: draftProjectLabel.trim(),
    });
    onToggleConfig(false);
  };

  const listId = "tl-project-labels-datalist";

  return (
    <div className="tl-scope-wrap">
      <div className="tl-scope-row">
        <div className="tl-scope-tabs" role="group" aria-label={S.scopeBindTitle}>
          <button
            type="button"
            className={`tl-scope-tab ${binding.scopeMode === "project" ? "tl-scope-tab-active" : ""}`}
            onClick={() => onChangeMode("project")}
            aria-pressed={binding.scopeMode === "project"}
            title={projectName ? `${S.scopeThisProject}: ${projectName}` : S.scopeThisProject}
          >
            {S.scopeThisProject}
          </button>
          <button
            type="button"
            className={`tl-scope-tab ${binding.scopeMode === "all" ? "tl-scope-tab-active" : ""}`}
            onClick={() => onChangeMode("all")}
            aria-pressed={binding.scopeMode === "all"}
          >
            {S.scopeAllBase}
          </button>
        </div>

        <button
          type="button"
          className={`tl-icon-btn ${isOpenConfig ? "tl-icon-btn-active" : ""}`}
          onClick={() => onToggleConfig(!isOpenConfig)}
          title={S.scopeBindToggle}
          aria-label={S.scopeBindToggle}
          aria-expanded={isOpenConfig}
        >
          ⚙
        </button>
      </div>

      {binding.scopeMode === "project" && (
        <div className="tl-scope-meta">
          {activeHint ? (
            <span className="tl-scope-badge" title={activeHint}>
              {activeHint}
              {isAutoMatched && <span className="tl-scope-auto"> · {S.scopeAutoBadge}</span>}
            </span>
          ) : (
            <span className="tl-muted-line">{S.scopeUnboundHint}</span>
          )}
        </div>
      )}

      {isOpenConfig && (
        <form className="tl-scope-form" onSubmit={handleSave}>
          <div className="tl-section-label">
            {S.scopeBindTitle}{projectName ? `: ${projectName}` : ""}
          </div>

          <label className="tl-field">
            <span className="tl-field-label">{S.scopeBranchLabel}</span>
            <select
              className="tl-select"
              value={draftBranchId}
              onChange={(e) => setDraftBranchId(e.target.value)}
            >
              <option value="">{S.scopeBranchNone}</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.parentPath.length > 0 ? `${b.parentPath.join(" / ")} / ${b.title}` : b.title}
                </option>
              ))}
            </select>
          </label>

          <label className="tl-field">
            <span className="tl-field-label">{S.scopeProjectLabel}</span>
            <input
              type="text"
              className="tl-text-input"
              list={listId}
              value={draftProjectLabel}
              onChange={(e) => setDraftProjectLabel(e.target.value)}
              placeholder={S.scopeProjectPlaceholder}
            />
            <datalist id={listId}>
              {projectLabels.map((lbl) => (
                <option key={lbl.value} value={lbl.value} />
              ))}
            </datalist>
          </label>

          <div className="tl-scope-form-actions">
            <button
              type="button"
              className="tl-link-btn"
              onClick={() => {
                onResetAuto();
                onToggleConfig(false);
              }}
            >
              {S.scopeResetAuto}
            </button>
            <button type="submit" className="tl-btn tl-btn-primary">
              {S.scopeSave}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
