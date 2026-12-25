# bb-plugin-trilium-lens

**Trilium Lens** is a local-first [BB](https://getbb.app) plugin (Sidebar Panel + Bento Widget) for searching, browsing, and capturing notes in your local [Trilium Notes / TriliumNext](https://github.com/TriliumNext/Notes) database via ETAPI and [Blind Vault](https://github.com/TuriaArt/bb-plugin-blind-vault).

> Русская версия документации: [README.ru.md](./README.ru.md)  
> Note: The widget UI is currently in Russian.

## Features

- **Full-text & label search** across your Trilium base (`text`, `"quoted phrases"`, `#label=value`, `#!negation`, Cyrillic & emoji support, 250 ms debounce, pagination).
- **Click-to-open resizable preview modal**: click any card (or press `Enter`/`Space`) to open a preview dialog with fixed header/footer, single scrollable body (sanitized plain-text preview ≤ 600 chars, clickable relations, labels), and drag-to-resize from any edge or corner (size saved in `localStorage`).
- **Feed density & full-width layouts**: toggle **Compact / Medium / Expanded** previews directly in the list, and switch between **1 col / 2 col / Grid** (responsive 3–4 columns on wide screens).
- **Topic chip interest map**: aggregates `#topic` labels with note counts; combine up to 5 chips with an **OR / AND** toggle (default **OR**) and properly quoted hyphenated labels.
- **Per-project filtering**: inside any BB project, toggle **This project / Full base**, auto-matching by Trilium folder name or `#project` label, or pin a custom folder/label per BB project (saved in `localStorage`).
- **Open & Ask Agent**: open notes **In panel**, **In browser** (exact note in full web UI), or **In Trilium** (activates/launches desktop app and copies note title for `Ctrl+K`); or click **Ask Agent** to spawn a BB thread with sanitized context.
- **Quick capture**: create a text note in any Trilium branch with labels; preserves input text if Trilium is offline.
- **Zero-knowledge privacy**:
  - Connects only to `localhost` / `127.0.0.1` / `[::1]`.
  - Runs ETAPI calls through `bb blind-vault run --with BB_TOKEN -- ...` — your token never touches plugin files, logs, or LLM context.
  - Protected Trilium notes (`isProtected: true`) are excluded everywhere and never sent to agents.

## Requirements

1. **Trilium Notes / TriliumNext** running locally at `http://localhost:37840` with ETAPI enabled.
2. **Blind Vault** plugin (`TuriaArt/bb-plugin-blind-vault`) installed in BB with your Trilium ETAPI token stored as `BB_TOKEN`.

## Install

```bash
bb plugin install git:https://github.com/TuriaArt/bb-plugin-trilium-lens.git
```

Or from a local checkout:

```bash
npm install
npm run build
bb plugin install .
```

## Development

```bash
npm run typecheck
npm test
npm run build
bb plugin reload trilium-lens
```

## Update Safety Rules (GG / BB Desktop)

- Never hardcode `Programs\bb\...\bb.cmd` or `Programs\GG\...\bb.cmd`. Always resolve the CLI via `resolveBbCmd()` (`BB_CLI` → `Programs\GG` → `Programs\bb` → `PATH`).
- Keep custom features in standalone plugins tracked in Git rather than editing GG Desktop installation files.
- After upgrading GG Desktop, run the healthcheck script to verify MCP connections, Blind Vault runners, and plugin RPCs.

## License

MIT © 2026 TuriaArt
