# agy-html-exporter

<p align="center">
  <img src="assets/logo.svg" width="96" height="96" alt="agy-html-exporter logo" />
</p>

<p align="center">
  <b>Zero-dependency HTML exporter plugin for Google Antigravity</b><br/>
  Export full conversations, selected turns, or any single reply into a clean, self-contained offline HTML file.
</p>

<p align="center">
  <a href="./README.md">中文文档</a> · <a href="./CHANGELOG.md">Changelog</a> · <a href="./LICENSE">MIT License</a>
</p>

---

## Features

- **Native side-pane UI (no chatting, zero token cost)**
  - Auto-detects the currently active conversation and supports searching/switching across the latest 100 conversations
  - Per-turn checkboxes, **Select All / Clear**, **Latest Reply**, and per-turn **Reply Only** shortcuts
  - Native OS folder picker (**Browse…**) with persistent last-used directory (`localStorage`)
- **Reply-only by default** for clean reading and sharing
  - Uncheck **Reply only** to optionally include user prompts, collapsible thinking blocks, and collapsible tool calls
- **Self-contained, offline-first HTML**
  - Zero npm dependencies (Node.js 18+ built-ins only)
  - Strips internal tags (`<USER_REQUEST>`, `<ADDITIONAL_METADATA>`, etc.)
  - XSS-safe Markdown rendering: headings, GFM tables, blockquotes, GitHub Alerts, nested/task lists, single-pass offline syntax highlighting, copy buttons
  - Local image Base64 embedding (up to 8 MB per image, 24 MB total)
  - Light/dark theme toggle, slide-over TOC drawer, print/PDF stylesheet
  - Optional on-demand CDN button to render **KaTeX** math and **Mermaid** diagrams (zero network requests on open)
- **Three ways to use**: native AUX_PANE side panel, `/export-html` slash command, or standalone web UI / CLI

## Installation

Requires **Antigravity** and **Node.js >= 18.0.0**.

### Windows (PowerShell)
```powershell
git clone https://github.com/<your-username>/agy-html-exporter.git
cd agy-html-exporter
.\install.ps1
```

### macOS / Linux
```bash
git clone https://github.com/<your-username>/agy-html-exporter.git
cd agy-html-exporter
chmod +x install.sh uninstall.sh
./install.sh
```

Enable **HTML Conversation Exporter** in Antigravity's **Customizations / Plugins** (or restart Antigravity if the UI cache has not yet surfaced the new panel), then open the **HTML Export** panel in the side pane.

To uninstall: run `.\uninstall.ps1` (Windows) or `./uninstall.sh` (macOS/Linux).

## CLI & Standalone Usage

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
