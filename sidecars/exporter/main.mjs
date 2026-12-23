#!/usr/bin/env node
/**
 * agy-html-exporter sidecar backend + AUX_PANE web UI.
 * Lets users export conversations, selected turns, or single replies directly
 * from Antigravity's side pane — zero chat turns, zero token cost.
 */

import { timingSafeEqual } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DEFAULT_OUT_DIR,
  getTranscriptPath,
  listLocalConversations,
  parseTranscript,
  exportConversation,
  openInBrowser,
  openFolder,
  truncate,
  formatLocalTime,
} from '../../scripts/export-html.mjs';

const SIDE_PORT = Number(process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || 0);
const UI_TOKEN = (process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN || '').trim();
const isStandalone = process.argv.includes('--standalone') || !SIDE_PORT;
const LISTEN_PORT = SIDE_PORT || Number(process.env.PORT || 43123);

const exportedFiles = new Set();

function findPreloadJs() {
  const candidates = [
    process.env.ANTIGRAVITY_APP_DATA_DIR &&
      path.join(process.env.ANTIGRAVITY_APP_DATA_DIR, 'lib', 'node_modules', 'sidecar_sdk', 'preload.js'),
    path.join(os.homedir(), '.gemini', 'antigravity', 'lib', 'node_modules', 'sidecar_sdk', 'preload.js'),
  ].filter(Boolean);
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8');
    } catch {
      // Try next candidate
    }
  }
  return '';
}

function isAuthorized(req, url) {
  if (url.pathname === '/preload.js') return true;
  if (!UI_TOKEN) return true; // Standalone local mode without host token
  const rawHeader = req.headers['x-sidecar-token'];
  const provided = String((Array.isArray(rawHeader) ? rawHeader[0] : rawHeader) || url.searchParams.get('token') || '');
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(UI_TOKEN, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

function fileUriToPath(uri) {
  if (!uri || typeof uri !== 'string') return '';
  if (!/^file:\/\//i.test(uri)) return '';
  let p = uri.replace(/^file:\/\//i, '');
  try {
    p = decodeURIComponent(p);
  } catch {
    // Keep raw
  }
  if (/^\/[A-Za-z]:/.test(p)) p = p.slice(1);
  return process.platform === 'win32' ? p.replace(/\//g, '\\') : p;
}

function validateConvId(id) {
  return typeof id === 'string' && /^[A-Za-z0-9_-]+$/.test(id);
}

function pickFolderNative(initialDir = '') {
  return new Promise((resolve, reject) => {
    const startDir = initialDir && fs.existsSync(initialDir) ? initialDir : DEFAULT_OUT_DIR;
    let cmd = '';
    let args = [];
    const env = { ...process.env, AGY_INITIAL_DIR: startDir };

    if (process.platform === 'win32') {
      cmd = 'powershell.exe';
      args = [
        '-NoProfile',
        '-STA',
        '-WindowStyle', 'Hidden',
        '-Command',
        [
          '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)',
          'Add-Type -AssemblyName System.Windows.Forms',
          '$owner = New-Object System.Windows.Forms.Form',
          '$owner.TopMost = $true',
          '$owner.Width = 0; $owner.Height = 0',
          '$owner.StartPosition = "Manual"; $owner.Location = New-Object System.Drawing.Point(-32000, -32000)',
          '$owner.ShowInTaskbar = $false',
          '$dlg = New-Object System.Windows.Forms.FolderBrowserDialog',
          '$dlg.Description = "选择 HTML 导出保存目录"',
          '$dlg.ShowNewFolderButton = $true',
          'if ($env:AGY_INITIAL_DIR -and (Test-Path -LiteralPath $env:AGY_INITIAL_DIR)) { $dlg.SelectedPath = $env:AGY_INITIAL_DIR }',
          'try {',
          '  $owner.Show()',
          '  $owner.Activate()',
          '  $res = $dlg.ShowDialog($owner)',
          '  if ($res -eq [System.Windows.Forms.DialogResult]::OK -and $dlg.SelectedPath) { [Console]::Write($dlg.SelectedPath) }',
          '} finally { $owner.Dispose() }',
        ].join('; '),
      ];
    } else if (process.platform === 'darwin') {
      cmd = 'osascript';
      args = ['-e', 'try\nPOSIX path of (choose folder with prompt "选择 HTML 导出保存目录")\non error\n""\nend try'];
    } else {
      cmd = 'zenity';
      args = ['--file-selection', '--directory', '--title=选择 HTML 导出保存目录'];
    }

    const child = spawn(cmd, args, { env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const stdoutChunks = [];
    const stderrChunks = [];
    const timer = setTimeout(() => {
      try { child.kill(); } catch {}
      reject(new Error('Folder picker timed out'));
    }, 120000);

    child.stdout.on('data', (c) => stdoutChunks.push(c));
    child.stderr.on('data', (c) => stderrChunks.push(c));
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const selected = Buffer.concat(stdoutChunks).toString('utf8').trim();
      if (code === 0) {
        resolve(selected);
      } else if (process.platform !== 'win32' && code === 1) {
        // User canceled zenity/osascript
        resolve('');
      } else {
        const errText = Buffer.concat(stderrChunks).toString('utf8').trim();
        reject(new Error(errText || `Folder picker exited with code ${code}`));
      }
    });
  });
}

function renderPanelHtml() {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>HTML Export</title>
<script src="/preload.js"></script>
<style>
  :root {
    color-scheme: light dark;
    --bg: var(--background, #f8fafc);
    --fg: var(--foreground, #0f172a);
    --card-bg: var(--card, #ffffff);
    --muted-bg: var(--muted, #f1f5f9);
    --muted-fg: var(--muted-foreground, #64748b);
    --line: var(--border, rgba(148, 163, 184, 0.28));
    --accent: var(--primary, #0284c7);
    --accent-fg: var(--primary-foreground, #ffffff);
    --accent-soft: color-mix(in srgb, var(--accent) 14%, transparent);
    --ok: #10b981;
    --err: #ef4444;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: var(--background, #0f172a);
      --fg: var(--foreground, #e2e8f0);
      --card-bg: var(--card, #111827);
      --muted-bg: var(--muted, #1e293b);
      --muted-fg: var(--muted-foreground, #94a3b8);
      --line: var(--border, rgba(148, 163, 184, 0.2));
      --accent: var(--primary, #38bdf8);
      --accent-fg: var(--primary-foreground, #0b1120);
    }
  }
  * { box-sizing: border-box; }
  [hidden] { display: none !important; }
  html, body { height: 100%; margin: 0; }
  body {
    background: var(--bg);
    color: var(--fg);
    font: 13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", Roboto, sans-serif;
    display: flex;
    flex-direction: column;
  }
  .header {
    padding: 10px 12px;
    border-bottom: 1px solid var(--line);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    background: var(--card-bg);
    flex-shrink: 0;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 7px;
    font-weight: 600;
    font-size: 13.5px;
    min-width: 0;
  }
  .brand-dot {
    width: 9px;
    height: 9px;
    border-radius: 999px;
    background: var(--accent);
    flex-shrink: 0;
  }
  .icon-btn {
    appearance: none;
    border: 1px solid var(--line);
    background: transparent;
    color: var(--muted-fg);
    border-radius: 7px;
    padding: 4px 8px;
    font-size: 12px;
    cursor: pointer;
    flex-shrink: 0;
  }
  .icon-btn:hover { background: var(--muted-bg); color: var(--fg); }

  .main {
    flex: 1;
    overflow-y: auto;
    padding: 10px 12px 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .section {
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--card-bg);
    padding: 10px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .sec-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    font-size: 11.5px;
    font-weight: 600;
    color: var(--muted-fg);
  }
  .badge {
    font-size: 10.5px;
    font-weight: 600;
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--accent-soft);
    color: var(--accent);
  }
  input[type="text"], select {
    width: 100%;
    border: 1px solid var(--line);
    border-radius: 7px;
    background: var(--bg);
    color: var(--fg);
    padding: 6px 8px;
    font-size: 12.5px;
    outline: none;
  }
  input[type="text"]:focus, select:focus {
    border-color: var(--accent);
  }

  .quick-row {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-wrap: wrap;
  }
  .mini-btn {
    appearance: none;
    border: 1px solid var(--line);
    background: var(--muted-bg);
    color: var(--fg);
    border-radius: 6px;
    padding: 2px 7px;
    font-size: 11px;
    cursor: pointer;
    white-space: nowrap;
  }
  .mini-btn:hover { border-color: var(--accent); color: var(--accent); }
  .mini-btn.accent {
    background: var(--accent-soft);
    border-color: color-mix(in srgb, var(--accent) 40%, transparent);
    color: var(--accent);
  }

  .turns-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
    max-height: 290px;
    overflow-y: auto;
    padding-right: 2px;
  }
  .turn-item {
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 7px 8px;
    display: flex;
    align-items: flex-start;
    gap: 8px;
    background: var(--bg);
    transition: border-color .12s;
  }
  .turn-item.checked {
    border-color: color-mix(in srgb, var(--accent) 45%, var(--line));
    background: color-mix(in srgb, var(--accent-soft) 35%, var(--bg));
  }
  .turn-item input[type="checkbox"] {
    margin-top: 2px;
    cursor: pointer;
    accent-color: var(--accent);
    flex-shrink: 0;
  }
  .turn-body {
    flex: 1;
    min-width: 0;
    cursor: pointer;
  }
  .turn-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    font-size: 11px;
    color: var(--muted-fg);
    margin-bottom: 2px;
  }
  .turn-num { font-weight: 650; color: var(--fg); }
  .turn-prompt {
    font-size: 12px;
    line-height: 1.35;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    word-break: break-word;
  }
  .turn-meta {
    margin-top: 3px;
    font-size: 11px;
    color: var(--muted-fg);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }
  .turn-stats {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 12px;
    padding: 4px 9px;
    border-radius: 999px;
    border: 1px solid var(--line);
    background: var(--bg);
    color: var(--muted-fg);
    cursor: pointer;
    user-select: none;
  }
  .chip input { display: none; }
  .chip.on {
    border-color: color-mix(in srgb, var(--accent) 50%, transparent);
    background: var(--accent-soft);
    color: var(--accent);
    font-weight: 500;
  }
  .chip.disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .dir-row {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .dir-row input[type="text"] {
    flex: 1;
    min-width: 0;
  }
  .dir-pick-btn {
    appearance: none;
    border: 1px solid var(--line);
    background: var(--muted-bg);
    color: var(--fg);
    border-radius: 7px;
    padding: 6px 10px;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .dir-pick-btn:hover { border-color: var(--accent); color: var(--accent); }
  .dir-pick-btn:disabled { opacity: 0.5; cursor: not-allowed; }

  .field-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 12px;
  }
  .field-row label { color: var(--muted-fg); flex-shrink: 0; }
  .field-row select { width: auto; min-width: 110px; padding: 4px 6px; }

  .status-box {
    border-radius: 9px;
    padding: 9px 10px;
    font-size: 12px;
    border: 1px solid var(--line);
    background: var(--muted-bg);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .status-box.ok {
    border-color: color-mix(in srgb, var(--ok) 45%, transparent);
    background: color-mix(in srgb, var(--ok) 10%, var(--card-bg));
  }
  .status-box.err {
    border-color: color-mix(in srgb, var(--err) 45%, transparent);
    background: color-mix(in srgb, var(--err) 10%, var(--card-bg));
    color: var(--err);
  }
  .status-path {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11px;
    color: var(--muted-fg);
    word-break: break-all;
  }

  .footer-bar {
    padding: 10px 12px;
    border-top: 1px solid var(--line);
    background: var(--card-bg);
    display: flex;
    gap: 8px;
    flex-shrink: 0;
  }
  .btn-primary, .btn-secondary {
    appearance: none;
    border-radius: 8px;
    padding: 8px 12px;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    border: 1px solid transparent;
    transition: opacity .15s, background .15s;
  }
  .btn-primary {
    flex: 1.5;
    background: var(--accent);
    color: var(--accent-fg);
  }
  .btn-secondary {
    flex: 1;
    background: var(--muted-bg);
    color: var(--fg);
    border-color: var(--line);
  }
  .btn-primary:hover, .btn-secondary:hover { opacity: 0.9; }
  .btn-primary:disabled, .btn-secondary:disabled { opacity: 0.5; cursor: not-allowed; }
  .empty {
    text-align: center;
    padding: 14px 8px;
    color: var(--muted-fg);
    font-size: 12px;
  }
</style>
</head>
<body>
  <header class="header">
    <div class="brand">
      <span class="brand-dot"></span>
      <span>HTML Export</span>
      <span class="badge" id="current-pill" hidden>当前对话</span>
    </div>
    <button class="icon-btn" id="btn-refresh" type="button" title="刷新列表">刷新</button>
  </header>

  <main class="main">
    <section class="section">
      <div class="sec-head">
        <span>选择对话</span>
        <span id="conv-count"></span>
      </div>
      <input type="text" id="conv-search" placeholder="搜索对话标题或 ID…" />
      <select id="conv-select"></select>
    </section>

    <section class="section">
      <div class="sec-head">
        <span>选择轮次 <span id="turn-summary" style="font-weight:400;"></span></span>
        <div class="quick-row">
          <button class="mini-btn" id="btn-all" type="button">全选</button>
          <button class="mini-btn" id="btn-none" type="button">清空</button>
          <button class="mini-btn accent" id="btn-last-reply" type="button">导最新回复</button>
        </div>
      </div>
      <div class="turns-list" id="turns-list">
        <div class="empty">正在加载对话…</div>
      </div>
    </section>

    <section class="section">
      <div class="sec-head"><span>导出选项</span></div>
      <div class="chips">
        <label class="chip on" id="chip-reply-only"><input type="checkbox" id="opt-reply-only" checked />仅回复内容</label>
        <label class="chip" id="chip-thinking"><input type="checkbox" id="opt-thinking" />思考（折叠）</label>
        <label class="chip" id="chip-tools"><input type="checkbox" id="opt-tools" />工具调用（折叠）</label>
        <label class="chip on" id="chip-images"><input type="checkbox" id="opt-images" checked />内嵌本地图片</label>
        <label class="chip" id="chip-cdn"><input type="checkbox" id="opt-cdn" />自动公式/流程图</label>
      </div>
      <div class="field-row">
        <label for="opt-theme">页面主题</label>
        <select id="opt-theme">
          <option value="auto">跟随系统</option>
          <option value="light">浅色</option>
          <option value="dark">深色</option>
        </select>
      </div>
      <div style="display:flex;flex-direction:column;gap:4px;">
        <label for="opt-outdir" style="font-size:11.5px;color:var(--muted-fg);">保存目录</label>
        <div class="dir-row">
          <input type="text" id="opt-outdir" placeholder="默认保存到 Downloads/agy-exports" />
          <button class="dir-pick-btn" id="btn-pick-dir" type="button">浏览…</button>
        </div>
      </div>
    </section>

    <div class="status-box" id="status-box" hidden>
      <div id="status-msg"></div>
      <div class="status-path" id="status-path" hidden></div>
      <div class="quick-row" id="status-actions" hidden>
        <button class="mini-btn accent" id="btn-open-file" type="button">打开文件</button>
        <button class="mini-btn" id="btn-open-dir" type="button">打开目录</button>
        <button class="mini-btn" id="btn-copy-path" type="button">复制路径</button>
        <button class="mini-btn" id="btn-download" type="button">下载</button>
      </div>
    </div>
  </main>

  <footer class="footer-bar">
    <button class="btn-secondary" id="btn-export" type="button">导出 HTML</button>
    <button class="btn-primary" id="btn-export-open" type="button">导出并打开</button>
  </footer>

<script>
(function () {
  const apiFetch = (url, options) => {
    if (window.sidecar && typeof window.sidecar.fetch === 'function') {
      return window.sidecar.fetch(url, options);
    }
    const headers = Object.assign({ 'Content-Type': 'application/json' }, (options && options.headers) || {});
    return fetch(url, Object.assign({}, options, { headers }));
  };

  const state = {
    activeConvId: (window.sidecar && window.sidecar.conversationId) || '',
    conversations: [],
    selectedConvId: '',
    turns: [],
    checkedTurns: new Set(),
    lastExport: null,
    defaultOutDir: '',
    busy: false,
  };

  const el = {
    currentPill: document.getElementById('current-pill'),
    convCount: document.getElementById('conv-count'),
    convSearch: document.getElementById('conv-search'),
    convSelect: document.getElementById('conv-select'),
    turnsList: document.getElementById('turns-list'),
    turnSummary: document.getElementById('turn-summary'),
    btnRefresh: document.getElementById('btn-refresh'),
    btnAll: document.getElementById('btn-all'),
    btnNone: document.getElementById('btn-none'),
    btnLastReply: document.getElementById('btn-last-reply'),
    optThinking: document.getElementById('opt-thinking'),
    optTools: document.getElementById('opt-tools'),
    optImages: document.getElementById('opt-images'),
    optReplyOnly: document.getElementById('opt-reply-only'),
    optCdn: document.getElementById('opt-cdn'),
    optTheme: document.getElementById('opt-theme'),
    optOutdir: document.getElementById('opt-outdir'),
    btnPickDir: document.getElementById('btn-pick-dir'),
    chipThinking: document.getElementById('chip-thinking'),
    chipTools: document.getElementById('chip-tools'),
    btnExport: document.getElementById('btn-export'),
    btnExportOpen: document.getElementById('btn-export-open'),
    statusBox: document.getElementById('status-box'),
    statusMsg: document.getElementById('status-msg'),
    statusPath: document.getElementById('status-path'),
    statusActions: document.getElementById('status-actions'),
    btnOpenFile: document.getElementById('btn-open-file'),
    btnOpenDir: document.getElementById('btn-open-dir'),
    btnCopyPath: document.getElementById('btn-copy-path'),
    btnDownload: document.getElementById('btn-download'),
  };

  // Sync chip styles + disable thinking/tools when reply-only is checked
  function syncReplyOnlyDeps() {
    const replyOnly = el.optReplyOnly.checked;
    el.optThinking.disabled = replyOnly;
    el.optTools.disabled = replyOnly;
    el.chipThinking.classList.toggle('disabled', replyOnly);
    el.chipTools.classList.toggle('disabled', replyOnly);
  }
  document.querySelectorAll('.chip').forEach((chip) => {
    const cb = chip.querySelector('input[type="checkbox"]');
    if (!cb) return;
    const sync = () => chip.classList.toggle('on', cb.checked);
    cb.addEventListener('change', sync);
    sync();
  });
  el.optReplyOnly.addEventListener('change', syncReplyOnlyDeps);
  syncReplyOnlyDeps();

  const OUTDIR_STORAGE_KEY = 'agy_html_export_outdir';
  let savedOutDir = '';
  try { savedOutDir = localStorage.getItem(OUTDIR_STORAGE_KEY) || ''; } catch {}
  if (savedOutDir) el.optOutdir.value = savedOutDir;
  el.optOutdir.addEventListener('change', () => {
    const v = el.optOutdir.value.trim();
    try {
      if (v) localStorage.setItem(OUTDIR_STORAGE_KEY, v);
      else localStorage.removeItem(OUTDIR_STORAGE_KEY);
    } catch {}
    savedOutDir = v;
  });

  function showStatus(kind, msg, exportInfo) {
    el.statusBox.hidden = false;
    el.statusBox.className = 'status-box ' + (kind || '');
    el.statusMsg.textContent = msg;
    if (exportInfo && exportInfo.output) {
      el.statusPath.hidden = false;
      el.statusPath.textContent = exportInfo.output;
      el.statusActions.hidden = false;
    } else {
      el.statusPath.hidden = true;
      el.statusActions.hidden = true;
    }
  }

  function setBusy(busy) {
    state.busy = busy;
    el.btnExport.disabled = busy;
    el.btnExportOpen.disabled = busy;
    el.btnLastReply.disabled = busy;
  }

  function renderConvSelect() {
    const q = el.convSearch.value.trim().toLowerCase();
    const list = q
      ? state.conversations.filter((c) => c.title.toLowerCase().includes(q) || c.id.toLowerCase().includes(q))
      : state.conversations;
    el.convCount.textContent = state.conversations.length ? state.conversations.length + ' 条' : '';
    el.convSelect.innerHTML = '';
    if (list.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = '（无匹配对话）';
      el.convSelect.appendChild(opt);
      return;
    }
    for (const c of list) {
      const opt = document.createElement('option');
      opt.value = c.id;
      const prefix = c.id === state.activeConvId ? '[当前] ' : '';
      opt.textContent = prefix + c.title + ' · ' + c.updatedLabel;
      el.convSelect.appendChild(opt);
    }
    if (state.selectedConvId && list.some((c) => c.id === state.selectedConvId)) {
      el.convSelect.value = state.selectedConvId;
    } else if (list[0]) {
      el.convSelect.value = list[0].id;
    }
    el.currentPill.hidden = !(state.activeConvId && el.convSelect.value === state.activeConvId);
  }

  function updateTurnSummary() {
    if (!state.turns.length) {
      el.turnSummary.textContent = '';
      return;
    }
    el.turnSummary.textContent = '（已选 ' + state.checkedTurns.size + '/' + state.turns.length + '）';
  }

  function renderTurns() {
    el.turnsList.innerHTML = '';
    if (!state.turns.length) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = '此对话暂无可导出的轮次';
      el.turnsList.appendChild(empty);
      updateTurnSummary();
      return;
    }
    for (const t of state.turns) {
      const row = document.createElement('div');
      const checked = state.checkedTurns.has(t.index);
      row.className = 'turn-item' + (checked ? ' checked' : '');

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = checked;
      cb.addEventListener('change', () => {
        if (cb.checked) state.checkedTurns.add(t.index);
        else state.checkedTurns.delete(t.index);
        row.classList.toggle('checked', cb.checked);
        updateTurnSummary();
      });

      const body = document.createElement('div');
      body.className = 'turn-body';
      body.addEventListener('click', () => {
        cb.checked = !cb.checked;
        cb.dispatchEvent(new Event('change'));
      });

      const top = document.createElement('div');
      top.className = 'turn-top';
      const num = document.createElement('span');
      num.className = 'turn-num';
      num.textContent = 'Turn ' + t.index;
      const tm = document.createElement('span');
      tm.textContent = t.timeLabel || '';
      top.appendChild(num);
      top.appendChild(tm);

      const prompt = document.createElement('div');
      prompt.className = 'turn-prompt';
      prompt.textContent = t.promptPreview || '（无文本提问）';

      const meta = document.createElement('div');
      meta.className = 'turn-meta';
      const stats = document.createElement('span');
      stats.className = 'turn-stats';
      const bits = [];
      if (t.hasReply) bits.push('回复 ' + t.replyLength + ' 字');
      else bits.push('暂无回复');
      if (t.thinkingCount) bits.push('思考 ' + t.thinkingCount);
      if (t.toolCount) bits.push('工具 ' + t.toolCount);
      stats.textContent = bits.join(' · ');

      const replyBtn = document.createElement('button');
      replyBtn.type = 'button';
      replyBtn.className = 'mini-btn';
      replyBtn.textContent = '仅导回复';
      replyBtn.disabled = !t.hasReply;
      replyBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        void doExport({ mode: 'reply', turn: t.index, replyOnly: true, open: true });
      });

      meta.appendChild(stats);
      meta.appendChild(replyBtn);

      body.appendChild(top);
      body.appendChild(prompt);
      body.appendChild(meta);

      row.appendChild(cb);
      row.appendChild(body);
      el.turnsList.appendChild(row);
    }
    updateTurnSummary();
  }

  async function loadTurns(convId) {
    if (!convId) {
      state.turns = [];
      state.checkedTurns.clear();
      renderTurns();
      return;
    }
    el.turnsList.innerHTML = '<div class="empty">正在读取轮次…</div>';
    try {
      const res = await apiFetch('/api/conversation?id=' + encodeURIComponent(convId));
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '加载失败');
      state.turns = data.turns || [];
      state.checkedTurns = new Set(state.turns.map((t) => t.index));
      renderTurns();
    } catch (err) {
      el.turnsList.innerHTML = '';
      const d = document.createElement('div');
      d.className = 'empty';
      d.textContent = '读取失败：' + err.message;
      el.turnsList.appendChild(d);
    }
  }

  async function loadInfo() {
    try {
      const res = await apiFetch('/api/info');
      const data = await res.json();
      if (data.defaultOutDir) {
        state.defaultOutDir = data.defaultOutDir;
        if (!el.optOutdir.value) el.optOutdir.value = data.defaultOutDir;
      }
      if (window.sidecar && typeof window.sidecar.getWorkspaceUris === 'function' && !savedOutDir) {
        try {
          const uris = await Promise.race([
            window.sidecar.getWorkspaceUris(),
            new Promise((r) => setTimeout(() => r([]), 500)),
          ]);
          if (Array.isArray(uris) && uris[0]) {
            const wsRes = await apiFetch('/api/resolve-outdir', {
              method: 'POST',
              body: JSON.stringify({ workspaceUri: uris[0] }),
            });
            const wsData = await wsRes.json();
            if (wsData.outDir && !savedOutDir) el.optOutdir.value = wsData.outDir;
          }
        } catch {}
      }
    } catch {}
  }

  async function loadConversations(preserveSelected) {
    try {
      const res = await apiFetch('/api/conversations');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '无法读取对话列表');
      state.conversations = data.conversations || [];
      if (!preserveSelected || !state.selectedConvId) {
        if (state.activeConvId && state.conversations.some((c) => c.id === state.activeConvId)) {
          state.selectedConvId = state.activeConvId;
        } else if (state.conversations[0]) {
          state.selectedConvId = state.conversations[0].id;
        }
      }
      renderConvSelect();
      await loadTurns(state.selectedConvId);
    } catch (err) {
      showStatus('err', '加载对话列表失败：' + err.message);
    }
  }

  async function doExport(overrides) {
    if (state.busy) return;
    const convId = el.convSelect.value;
    if (!convId) {
      showStatus('err', '请先选择一个对话。');
      return;
    }
    const payload = Object.assign({
      convId,
      turnIndices: Array.from(state.checkedTurns).sort((a, b) => a - b),
      replyOnly: el.optReplyOnly.checked,
      includeThinking: el.optThinking.checked,
      includeTools: el.optTools.checked,
      embedImages: el.optImages.checked,
      cdn: el.optCdn.checked,
      theme: el.optTheme.value,
      outDir: el.optOutdir.value.trim(),
      open: false,
    }, overrides || {});

    if (payload.mode !== 'reply' && (!payload.turnIndices || payload.turnIndices.length === 0)) {
      showStatus('err', '请至少勾选一轮对话，或点击「导最新回复」。');
      return;
    }

    setBusy(true);
    showStatus('', '正在导出 HTML…');
    try {
      const res = await apiFetch('/api/export', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || '导出失败');
      state.lastExport = data;
      showStatus('ok', '已导出：' + data.scope + '（' + data.sizeFormatted + '）', data);
    } catch (err) {
      showStatus('err', '导出失败：' + err.message);
    } finally {
      setBusy(false);
    }
  }

  el.convSearch.addEventListener('input', renderConvSelect);
  el.convSelect.addEventListener('change', () => {
    state.selectedConvId = el.convSelect.value;
    el.currentPill.hidden = !(state.activeConvId && state.selectedConvId === state.activeConvId);
    void loadTurns(state.selectedConvId);
  });
  el.btnRefresh.addEventListener('click', () => void loadConversations(true));
  el.btnAll.addEventListener('click', () => {
    state.checkedTurns = new Set(state.turns.map((t) => t.index));
    renderTurns();
  });
  el.btnNone.addEventListener('click', () => {
    state.checkedTurns.clear();
    renderTurns();
  });
  el.btnLastReply.addEventListener('click', () => {
    void doExport({ mode: 'reply', replyOnly: true, open: true });
  });
  el.btnPickDir.addEventListener('click', async () => {
    el.btnPickDir.disabled = true;
    const prev = el.btnPickDir.textContent;
    el.btnPickDir.textContent = '选择中…';
    try {
      const res = await apiFetch('/api/pick-folder', {
        method: 'POST',
        body: JSON.stringify({ initialDir: el.optOutdir.value.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '无法打开目录选择器');
      if (data.path) {
        el.optOutdir.value = data.path;
        savedOutDir = data.path;
        try { localStorage.setItem(OUTDIR_STORAGE_KEY, data.path); } catch {}
      }
    } catch (err) {
      showStatus('err', '选择目录失败：' + err.message);
    } finally {
      el.btnPickDir.disabled = false;
      el.btnPickDir.textContent = prev;
    }
  });

  el.btnExport.addEventListener('click', () => void doExport({ open: false }));
  el.btnExportOpen.addEventListener('click', () => void doExport({ open: true }));

  el.btnOpenFile.addEventListener('click', () => {
    if (!state.lastExport) return;
    void apiFetch('/api/open', { method: 'POST', body: JSON.stringify({ path: state.lastExport.output }) });
  });
  el.btnOpenDir.addEventListener('click', () => {
    if (!state.lastExport) return;
    void apiFetch('/api/open-folder', { method: 'POST', body: JSON.stringify({ path: state.lastExport.output }) });
  });
  el.btnCopyPath.addEventListener('click', () => {
    if (!state.lastExport) return;
    const text = state.lastExport.output;
    const done = () => {
      el.btnCopyPath.textContent = '已复制';
      setTimeout(() => { el.btnCopyPath.textContent = '复制路径'; }, 1200);
    };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(done).catch(() => {});
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch {}
      document.body.removeChild(ta);
      done();
    }
  });
  el.btnDownload.addEventListener('click', async () => {
    if (!state.lastExport) return;
    try {
      const res = await apiFetch('/api/download?path=' + encodeURIComponent(state.lastExport.output));
      if (!res.ok) throw new Error('下载失败');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const parts = state.lastExport.output.split(/[\\\\/]/);
      a.download = parts[parts.length - 1] || 'export.html';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      showStatus('err', err.message);
    }
  });

  if (window.sidecar && typeof window.sidecar.onWorkspaceChange === 'function') {
    window.sidecar.onWorkspaceChange(async (uris) => {
      if (Array.isArray(uris) && uris[0] && !savedOutDir) {
        try {
          const wsRes = await apiFetch('/api/resolve-outdir', {
            method: 'POST',
            body: JSON.stringify({ workspaceUri: uris[0] }),
          });
          const wsData = await wsRes.json();
          if (wsData.outDir && !savedOutDir) el.optOutdir.value = wsData.outDir;
        } catch {}
      }
    });
  }

  void loadInfo();
  void loadConversations(false);
})();
</script>
</body>
</html>`;
}

const preloadJs = findPreloadJs();

const server = createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${LISTEN_PORT}`);

  if (req.method === 'GET' && url.pathname === '/preload.js') {
    res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
    res.end(preloadJs);
    return;
  }

  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(renderPanelHtml());
    return;
  }

  if (!isAuthorized(req, url)) {
    sendJson(res, 401, { error: 'unauthorized' });
    return;
  }

  try {
    if (req.method === 'GET' && url.pathname === '/api/info') {
      sendJson(res, 200, { ok: true, defaultOutDir: DEFAULT_OUT_DIR, standalone: isStandalone });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/resolve-outdir') {
      const body = await readJsonBody(req);
      const wsPath = fileUriToPath(body.workspaceUri);
      const outDir = wsPath ? path.join(wsPath, 'exports') : DEFAULT_OUT_DIR;
      sendJson(res, 200, { ok: true, outDir });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/pick-folder') {
      const body = await readJsonBody(req);
      const initialDir = typeof body.initialDir === 'string' ? body.initialDir.trim() : '';
      const selected = await pickFolderNative(initialDir);
      sendJson(res, 200, { ok: true, path: selected || '' });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/conversations') {
      const convs = await listLocalConversations(100);
      sendJson(res, 200, {
        ok: true,
        conversations: convs.map((c) => ({
          id: c.id,
          title: c.title,
          updateTime: c.updateTime,
          updatedLabel: formatLocalTime(c.updateTime),
          sizeBytes: c.sizeBytes,
        })),
      });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/conversation') {
      const id = url.searchParams.get('id') || '';
      if (!validateConvId(id)) {
        sendJson(res, 400, { error: 'Invalid conversation ID' });
        return;
      }
      const tp = getTranscriptPath(id);
      if (!tp) {
        sendJson(res, 404, { error: 'Transcript not found' });
        return;
      }
      const turns = parseTranscript(tp);
      sendJson(res, 200, {
        ok: true,
        id,
        turns: turns.map((t) => ({
          index: t.index,
          timeLabel: formatLocalTime(t.userTime),
          promptPreview: truncate(t.userText.replace(/\s+/g, ' ').trim(), 120),
          hasReply: Boolean(t.finalReply && t.finalReply.trim()),
          replyLength: t.finalReply ? t.finalReply.length : 0,
          thinkingCount: t.activity.filter((a) => a.kind === 'thinking').length,
          toolCount: t.activity.filter((a) => a.kind === 'tool').length,
        })),
      });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/export') {
      const body = await readJsonBody(req);
      if (!validateConvId(body.convId)) {
        sendJson(res, 400, { error: 'Invalid conversation ID' });
        return;
      }
      const result = await exportConversation({
        conv: body.convId,
        mode: body.mode === 'reply' ? 'reply' : '',
        turn: Number.isInteger(body.turn) ? body.turn : null,
        turnIndices: Array.isArray(body.turnIndices) ? body.turnIndices : null,
        replyOnly: body.replyOnly !== false,
        includeThinking: Boolean(body.includeThinking),
        includeTools: Boolean(body.includeTools),
        embedImages: body.embedImages !== false,
        cdn: Boolean(body.cdn),
        theme: ['auto', 'light', 'dark'].includes(body.theme) ? body.theme : 'auto',
        outDir: typeof body.outDir === 'string' && body.outDir.trim() ? body.outDir.trim() : DEFAULT_OUT_DIR,
        open: Boolean(body.open),
      });
      exportedFiles.add(path.resolve(result.output));
      sendJson(res, 200, result);
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/open') {
      const body = await readJsonBody(req);
      const target = typeof body.path === 'string' ? path.resolve(body.path) : '';
      if (!target || !exportedFiles.has(target) || !fs.existsSync(target)) {
        sendJson(res, 403, { error: 'File is not in this session export list' });
        return;
      }
      openInBrowser(target);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/open-folder') {
      const body = await readJsonBody(req);
      const target = typeof body.path === 'string' ? path.resolve(body.path) : '';
      if (!target || !exportedFiles.has(target)) {
        sendJson(res, 403, { error: 'File is not in this session export list' });
        return;
      }
      openFolder(target);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/download') {
      const target = path.resolve(url.searchParams.get('path') || '');
      if (!target || !exportedFiles.has(target) || !fs.existsSync(target)) {
        sendJson(res, 403, { error: 'File is not in this session export list' });
        return;
      }
      const data = fs.readFileSync(target);
      const filename = path.basename(target);
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
        'Content-Length': data.length,
      });
      res.end(data);
      return;
    }

    sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    sendJson(res, 500, { error: err.message || String(err) });
  }
});

server.listen(LISTEN_PORT, '127.0.0.1', () => {
  const actualPort = server.address().port;
  console.log(`[agy-html-exporter] sidecar UI listening at http://127.0.0.1:${actualPort}`);
  if (isStandalone && process.argv.includes('--open')) {
    openInBrowser(`http://127.0.0.1:${actualPort}`);
  }
});
