---
name: export-html
description: Export an Antigravity conversation, a specific turn range, or a single assistant reply into a standalone offline HTML file for easy reading and sharing.
---

# Export Conversation to HTML

Use this skill when the user invokes `/export-html` or asks to save/export a conversation, part of a conversation, or a specific Antigravity reply as an HTML file.

## Script Location

Locate the script relative to this skill directory:
`<PLUGIN_ROOT>/scripts/export-html.mjs`
(On Windows, typically `$env:USERPROFILE\.gemini\config\plugins\agy-html-exporter\scripts\export-html.mjs`.)

## Workflow

1. **Determine the target conversation**:
   - Default to the current conversation (`$env:ANTIGRAVITY_CONVERSATION_ID` / `--conv`).
   - If the user asks for another conversation by title or keyword, pass `--search "<query>"` or run `--list` first to find the matching conversation ID.
2. **Determine scope and options** (defaults apply when unspecified):
   - **Full conversation**: `--mode full` (default when user says "这段对话" / "整个对话" / doesn't restrict range).
   - **Last assistant reply**: `--last-reply` (automatically selects the latest completed turn that already has a final assistant reply).
   - **Specific turn**: `--turn <n>` (add `--reply-only` if the user wants only the assistant's reply from that turn).
   - **Turn range**: `--from <start> --to <end>`.
   - **Default content**: reply-only (`--reply-only` is enabled by default, omitting user prompts, thinking, and tool calls). Pass `--with-prompt` if the user wants user messages included, `--with-thinking` / `--with-tools` to include collapsible thinking/tool blocks, or `--full-content` for everything.
   - **Format**: default is `html`; pass `--format md` (Markdown with YAML frontmatter) or `--format json` (`schemaVersion: "1.3"`) if requested.
   - **Title / Subtitle**: pass `--title "<title>"` and/or `--subtitle "<subtitle>"` when the user wants custom headers.
   - **Batch archive**: pass `--batch <id1,id2,...>` to export multiple conversations together with a searchable offline `index.html`.
   - **Output location**:
     - If an active workspace exists, pass `--out-dir "<workspace>/exports"` (unless the user specifies another path with `--out` or `--out-dir`).
     - If no workspace is active, omit `--out-dir` so the script saves to `~/Downloads/agy-exports/`.
   - Pass `--open` if the user asks to open/preview it in the browser.
   - Pass `--cdn` only if the user asks for automatic online KaTeX/Mermaid rendering on open (the HTML already includes an on-demand button to enable it later).
3. **Run the script** with `node`:
   ```powershell
   node "$env:USERPROFILE\.gemini\config\plugins\agy-html-exporter\scripts\export-html.mjs" --conv $env:ANTIGRAVITY_CONVERSATION_ID [options]
   ```
   (On macOS/Linux, use `node "$HOME/.gemini/config/plugins/agy-html-exporter/scripts/export-html.mjs" ...`.)
4. **Report the result**:
   - Share the saved file path as a clickable `file:///` markdown link.
   - Briefly state what was exported (title/scope, turn count, file size).
   - Mention if any local images were embedded or skipped.
   - Do **not** summarize the full conversation content back to the user.
