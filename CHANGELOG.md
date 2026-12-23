# Changelog

All notable changes to this project will be documented in this file.

## [1.3.0] - 2026-12-23

### Added
- **Multi-format export**: Export as `HTML`, `Markdown` (`.md` with YAML frontmatter), and/or structured `JSON` (`schemaVersion: "1.3"`) from the same side pane (multi-select chips) or CLI (`--format html|md|json`).
- **Batch export + searchable archive hub (`index.html`)**: New **批量归档** tab in the side-pane UI (and `--batch <id1,id2,...>` CLI flag) exports multiple conversations at once and automatically generates a portable, searchable, filterable, sortable offline `index.html`.
- **Interactive offline reader enhancements**:
  - Top reading progress bar.
  - Full-text search bar (`Ctrl+K` or `/`) with `<mark>` highlighting, match counter, Prev/Next navigation, and auto-expanding collapsed blocks containing hits.
  - Typography controls (`A-`/`A+` font size and `窄`/`标准`/`宽` reading width) persisted in `localStorage`.
  - Offline per-turn bookmarks (`☆ 书签`) listed inside the TOC drawer and persisted per conversation.
- **Custom title & subtitle + quick copy**: Optional title/subtitle fields in the UI (`--title` / `--subtitle` in CLI), top-bar **复制 MD** button, and per-turn **MD** / **文本** copy buttons backed by `</script>`-safe JSON payloads.

## [1.2.0] - 2026-12-23

### Added
- Native OS folder picker button (`浏览…`) in the side-pane UI (`POST /api/pick-folder`), supporting Windows (`FolderBrowserDialog` with TopMost owner & UTF-8 output), macOS (`osascript`), and Linux (`zenity`).
- Persistent save directory preference via `localStorage`.
- Opt-in CLI flags: `--with-prompt`, `--with-thinking`, `--with-tools`, and `--full-content`.

### Changed
- Default export mode in UI, sidecar API, and CLI changed to **reply-only** (`仅回复内容`) for cleaner reading and sharing.
- Thinking and tool-call chips are unchecked and disabled while reply-only mode is active.
- Side-pane conversation list limit increased from 60 to 100 (turns have no hard cap).
- Scope labels now clearly distinguish reply-only exports (e.g. `仅回复 · 15 轮`, `已选 2 轮回复`).

## [1.1.0] - 2026-12-23

### Added
- Native Antigravity auxiliary side-pane UI (`sidecars/exporter/sidecar.json` + `sidecars/exporter/main.mjs`) so users can export directly without chatting or spending tokens.
- Auto-detection of the active conversation (`window.sidecar.conversationId`), live search, arbitrary multi-turn checkboxes (`turnIndices`), quick actions (`全选` / `清空` / `导最新回复` / per-turn `仅导回复`).
- Token-authenticated loopback API (`X-Sidecar-Token` with `timingSafeEqual`) and session-scoped allowlist for `/api/open`, `/api/open-folder`, and `/api/download`.
- Standalone local web mode (`--standalone`).

### Changed
- Refactored `scripts/export-html.mjs` to expose reusable functions for both CLI and sidecar UI.

## [1.0.0] - 2026-12-23

### Added
- Initial plugin manifest (`plugin.json`), logo (`assets/logo.svg`), and `/export-html` skill.
- Zero-dependency standalone HTML exporter supporting full conversations, turn ranges, and single replies.
- Built-in XSS-safe Markdown renderer, single-pass offline syntax highlighter, GFM tables, GitHub Alerts, nested/task lists, Base64 local image embedding, light/dark theme toggle, TOC drawer, print/PDF styles, and optional on-demand KaTeX/Mermaid rendering.
