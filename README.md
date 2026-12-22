# bb-plugin-trilium-lens

**Trilium Lens** is a local-first [BB](https://getbb.app) plugin (Sidebar Panel + Bento Widget) for searching, browsing, and capturing notes in your local [Trilium Notes / TriliumNext](https://github.com/TriliumNext/Notes) database via ETAPI and [Blind Vault](https://github.com/TuriaArt/bb-plugin-blind-vault).

> Русская версия документации: [README.ru.md](./README.ru.md)  
> Note: The widget UI is currently in Russian.

## Features

- **Full-text & label search** across your Trilium base (`text`, `"quoted phrases"`, `#label=value`, `#!negation`, Cyrillic & emoji support, 250 ms debounce, pagination).
- **Expandable hover & keyboard cards** (Radix `HoverCard` + `Tab`/`Enter`/`Escape`): compact cards expand over the list without shifting neighboring rows, showing sanitized plain-text preview (≤ 600 chars), clickable relations, modified date, **Open in Trilium**, and **Ask Agent** (spawns a BB thread with sanitized context).
- **Topic chip interest map**: aggregates `#topic` labels with note counts; combine up to 5 chips with text search.
- **Per-project filtering**: inside any BB project, toggle **This project / Full base**, auto-matching by Trilium folder name or `#project` label, or pin a custom folder/label per BB project (saved in `localStorage`).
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

## License

MIT © 2026 TuriaArt
