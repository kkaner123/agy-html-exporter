# agy-html-exporter

<p align="center">
  <img src="assets/logo.svg" width="96" height="96" alt="agy-html-exporter logo" />
</p>

<p align="center">
  <b>Zero-dependency HTML exporter plugin for Google Antigravity</b><br/>
  Export full conversations, selected turns, or any single reply into a clean, self-contained offline HTML file.
</p>

<p align="center">
  <a href="./README.md">中文文档</a> · <a href="./CHANGELOG.md">Changelog</a> · <a href="./LICENSE">MIT License</a> · <a href="https://github.com/kkaner123/agy-html-exporter/actions">CI</a>
</p>

---

## Preview

### Workflow Demo

<p align="center">
  <img src="assets/demo.gif" width="900" alt="agy-html-exporter workflow demo" />
</p>

### Side-Pane UI (Light / Dark)

| Light Theme | Dark Theme |
| :---: | :---: |
| <img src="assets/panel-light.png" width="320" alt="HTML Export side panel light theme" /> | <img src="assets/panel-dark.png" width="320" alt="HTML Export side panel dark theme" /> |

### Exported Standalone HTML (Interactive Reader)

| Reply-Only (Light Theme) | Full Conversation with Search & Bookmarks (Dark Theme) |
| :---: | :---: |
| <img src="assets/export-reply-light.png" width="430" alt="Exported reply-only HTML light theme" /> | <img src="assets/export-full-dark.png" width="430" alt="Exported full conversation HTML dark theme" /> |

### Batch Archive Hub (`index.html`)

<p align="center">
  <img src="assets/archive-index.png" width="880" alt="Searchable offline archive index.html" />
</p>

---

## Features

- **Native side-pane UI (no chatting, zero token cost)**
  - Two tabs: **Single Export** and **Batch Archive**
  - Auto-detects the active conversation; search/switch across the latest 100 conversations
  - Per-turn checkboxes, **Select All / Clear**, **Latest Reply**, per-turn **Reply Only**, custom **Title & Subtitle**, and native OS folder picker (**Browse…**)
- **Multi-format export**: Export to **HTML**, **Markdown** (YAML frontmatter), and/or structured **JSON** (`schemaVersion: "1.3"`) in one click
- **Batch export + searchable archive (`index.html`)**: Bundle multiple conversations into a portable folder with a searchable, filterable, sortable offline `index.html`
- **Reply-only by default** — uncheck **Reply only** to include prompts, collapsible thinking blocks, and collapsible tool calls
- **Interactive offline reader**:
  - Top reading progress bar, full-text search (`Ctrl+K` / `/`) with match highlights & auto-expanding details
  - Font size (`A-`/`A+`) and reading width controls (`localStorage`)
  - Per-turn offline bookmarks listed inside the TOC drawer
  - One-click **Copy MD** (full page) and per-turn **MD / Text** copy buttons
  - Zero npm dependencies, Base64 image embedding, optional on-demand KaTeX & Mermaid rendering

## Installation

Requires **Antigravity** and **Node.js >= 18.0.0**.

### Windows (PowerShell)
```powershell
git clone https://github.com/kkaner123/agy-html-exporter.git
cd agy-html-exporter
.\install.ps1
```

### macOS / Linux
```bash
git clone https://github.com/kkaner123/agy-html-exporter.git
cd agy-html-exporter
chmod +x install.sh uninstall.sh
./install.sh
```

Enable **HTML Conversation Exporter** in Antigravity's **Customizations / Plugins** (or restart Antigravity if the UI cache has not yet surfaced the new panel), then open the **HTML Export** panel in the side pane.

To uninstall: run `.\uninstall.ps1` (Windows) or `./uninstall.sh` (macOS/Linux).

## Usage

### 1. Native Side-Pane UI (Recommended)
1. Open **HTML Export** in the right side pane.
2. The active conversation is preselected; search or switch conversations via the dropdown.
3. Check any turns you want, or click **Latest Reply** / per-turn **Reply Only**.
4. Leave **Reply only** checked for a clean shareable output, or uncheck it to include prompts, thinking, and tool calls.
5. Click **Browse…** to pick a save folder (persisted automatically).
6. Click **Export & Open** or **Export HTML**, then use **Open File / Open Folder / Copy Path / Download**.

### 2. Slash Command
Run `/export-html` in chat or ask naturally (e.g. "export the last reply to HTML").

### 3. Standalone Web UI & CLI
```bash
# Launch standalone browser UI
npm run standalone

# List recent local conversations
node scripts/export-html.mjs --list

# Export reply-only (default)
node scripts/export-html.mjs --conv <conversation-id> --open

# Export only the latest completed reply
node scripts/export-html.mjs --conv <conversation-id> --last-reply --open

# Export turns 2-4 with user prompts
node scripts/export-html.mjs --conv <conversation-id> --from 2 --to 4 --with-prompt

# Export everything (prompts + collapsible thinking + tool calls)
node scripts/export-html.mjs --conv <conversation-id> --full-content --open
```

## Limits

- **Turns**: No hard cap — all turns in `transcript_full.jsonl` are parsed and exported.
- **Conversation list**: Side pane displays the latest 100 conversations (CLI `--conv` works with any ID).
- **Tool output preview**: Truncated at 20,000 chars per tool call when tool blocks are enabled.
- **Embedded images**: 8 MB per file / 24 MB total.
- **Syntax highlighting**: Falls back to escaped plain text for blocks over 60,000 chars.

## Security

- Loopback-only (`127.0.0.1`) sidecar server.
- Timing-safe `X-Sidecar-Token` verification on all `/api/*` endpoints when launched by Antigravity.
- Strict conversation ID validation (`[A-Za-z0-9_-]+`).
- Session-scoped allowlist for `/api/open`, `/api/open-folder`, and `/api/download`.
- Strict HTML escaping and URL scheme sanitization in both exported HTML and sidecar UI.
- Native folder picker receives the initial directory via environment variable rather than string interpolation.

## Development & Tests

```bash
npm run check
npm test
```

## License

[MIT](./LICENSE)
