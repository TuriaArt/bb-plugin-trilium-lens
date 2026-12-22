## What you get

Trilium Lens adds a sidebar panel and a Bento widget inside BB that connect directly to your local Trilium Notes instance over ETAPI.

- **Full-text and label search**: query by text, quoted phrases, `#label=value`, and `#!label` negations, with 250 ms debounce and paginated loading.
- **Hover and keyboard preview cards**: each compact result row shows title, note type, parent path, and labels; hovering or focusing with `Tab` and `Enter` opens an overlay with a sanitized 600-character preview, clickable relations, modified date, **Open in Trilium**, and **Ask Agent** (spawns a BB thread pre-loaded with the sanitized note preview).
- **Topic chip map**: aggregates `#topic` labels across your notes with counts; select up to 5 chips to combine with text search.
- **Per-project scope**: when opened inside a BB project, switch between the current project and the full knowledge base, auto-matching by Trilium folder name or `#project` label, or pin a custom folder and `#project` label per BB project.
- **Quick capture**: write a note directly into a chosen Trilium branch with labels, preserving your typed text if Trilium is offline.

## How it works

Trilium remains the single source of truth. The plugin keeps no local database copy of your notes and restricts ETAPI requests to `localhost` (`127.0.0.1` / `[::1]`). Protected Trilium notes (`isProtected: true`) are filtered out on the backend and are never returned to the UI or passed to an agent.

All ETAPI calls run through the zero-knowledge [Blind Vault](https://github.com/TuriaArt/bb-plugin-blind-vault) runner (`bb blind-vault run --with BB_TOKEN -- ...`) so your Trilium ETAPI token never enters plugin code, config files, or logs.

## Requirements

- [TriliumNext / Trilium Notes](https://github.com/TriliumNext/Notes) running locally on `http://localhost:37840` with ETAPI enabled.
- [Blind Vault](https://github.com/TuriaArt/bb-plugin-blind-vault) plugin installed in BB with your Trilium ETAPI token stored under the key name `BB_TOKEN`.
- Interface language: the widget and panel UI are currently in Russian.
