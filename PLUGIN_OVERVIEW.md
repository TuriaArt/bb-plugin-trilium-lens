## What you get

Trilium Lens adds a sidebar panel and a Bento widget inside BB that connect directly to your local Trilium Notes instance over ETAPI.

- **Full-text and label search**: query by text, quoted phrases, `#label=value`, and `#!label` negations, with 250 ms debounce and paginated loading.
- **Click-to-open resizable preview modal**: click any note card to open a preview dialog with a fixed header/footer (actions are never clipped) and a scrollable body showing a sanitized 600-character preview, clickable relations, and labels. Resize from any edge or corner; the size persists in `localStorage`.
- **Flexible feed and layout**: switch between **Compact**, **Medium**, and **Expanded** card density, and between **1 column**, **2 columns**, and full-width responsive **Grid** (3–4 columns on wide screens).
- **Topic chip map**: aggregates `#topic` labels across your notes with counts; select up to 5 chips with an **OR / AND** toggle (defaults to **OR**) combined with text search.
- **Per-project scope**: when opened inside a BB project, switch between the current project and the full knowledge base, auto-matching by Trilium folder name or `#project` label, or pin a custom folder and `#project` label per BB project.
- **Three ways to open + Ask Agent**: open notes **In panel** (BB side panel, requires Trilium Network access), **In browser** (full Trilium web UI on the exact note), **In Trilium** (focuses/launches the desktop app and copies the note title for `Ctrl+K`), or click **Ask Agent** to spawn a BB thread with the sanitized preview.
- **Quick capture**: write a note directly into a chosen Trilium branch with labels, preserving your typed text if Trilium is offline.

## How it works

Trilium remains the single source of truth. The plugin keeps no local database copy of your notes and restricts ETAPI requests to `localhost` (`127.0.0.1` / `[::1]`). Protected Trilium notes (`isProtected: true`) are filtered out on the backend and are never returned to the UI or passed to an agent.

All ETAPI calls run through the zero-knowledge [Blind Vault](https://github.com/TuriaArt/bb-plugin-blind-vault) runner (`bb blind-vault run --with BB_TOKEN -- ...`) so your Trilium ETAPI token never enters plugin code, config files, or logs.

## Requirements

- [TriliumNext / Trilium Notes](https://github.com/TriliumNext/Notes) running locally on `http://localhost:37840` with ETAPI enabled.
- [Blind Vault](https://github.com/TuriaArt/bb-plugin-blind-vault) plugin installed in BB with your Trilium ETAPI token stored under the key name `BB_TOKEN`.
- Interface language: the widget and panel UI are currently in Russian.
