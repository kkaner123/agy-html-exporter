#!/usr/bin/env node
/**
 * agy-html-exporter: Export Antigravity conversations, turn ranges,
 * or a single assistant reply into a standalone offline HTML file.
 * Zero external dependencies. Requires Node.js 18+.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BRAIN_DIR = path.join(os.homedir(), '.gemini', 'antigravity', 'brain');
const DEFAULT_OUT_DIR = path.join(os.homedir(), 'Downloads', 'agy-exports');
const MAX_TOOL_OUTPUT_CHARS = 20000;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_IMAGE_BYTES = 24 * 1024 * 1024;

// ---------------------------------------------------------------------------
// CLI Parsing
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const opts = {
    conv: '',
    latest: false,
    search: '',
    list: false,
    mode: '', // full | reply | range
    lastReply: false,
    replyOnly: true,
    turn: null,
    from: null,
    to: null,
    includeThinking: false,
    includeTools: false,
    expandThinking: false,
    expandTools: false,
    embedImages: true,
    cdn: false,
    theme: 'auto', // auto | light | dark
    format: 'html', // html | md | json
    title: '',
    subtitle: '',
    batch: '',
    batchIndex: true,
    out: '',
    outDir: '',
    open: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${a}`);
      const val = argv[i + 1];
      if (!val || (val.startsWith('--') && val.length > 2)) {
        throw new Error(`Missing value for ${a} (got flag "${val}")`);
      }
      return argv[++i];
    };
    const nextInt = () => {
      const raw = next();
      const n = Number.parseInt(raw, 10);
      if (!Number.isFinite(n) || n < 1) throw new Error(`Invalid positive integer for ${a}: ${raw}`);
      return n;
    };

    switch (a) {
      case '-h':
      case '--help':
        opts.help = true;
        break;
      case '--conv':
      case '-c':
        opts.conv = next();
        break;
      case '--latest':
        opts.latest = true;
        break;
      case '--search':
      case '-s':
        opts.search = next();
        break;
      case '--list':
      case '-l':
        opts.list = true;
        break;
      case '--mode':
      case '-m': {
        const m = next().toLowerCase();
        if (!['full', 'reply', 'range'].includes(m)) {
          throw new Error(`Invalid --mode: ${m} (expected full|reply|range)`);
        }
        opts.mode = m;
        break;
      }
      case '--last-reply':
        opts.lastReply = true;
        opts.replyOnly = true;
        opts.mode = 'reply';
        break;
      case '--reply-only':
        opts.replyOnly = true;
        break;
      case '--with-prompt':
        opts.replyOnly = false;
        break;
      case '--with-thinking':
        opts.replyOnly = false;
        opts.includeThinking = true;
        break;
      case '--with-tools':
        opts.replyOnly = false;
        opts.includeTools = true;
        break;
      case '--full-content':
        opts.replyOnly = false;
        opts.includeThinking = true;
        opts.includeTools = true;
        break;
      case '--turn':
      case '-t':
        opts.turn = nextInt();
        break;
      case '--from':
        opts.from = nextInt();
        break;
      case '--to':
        opts.to = nextInt();
        break;
      case '--no-thinking':
        opts.includeThinking = false;
        break;
      case '--no-tools':
        opts.includeTools = false;
        break;
      case '--minimal':
        opts.includeThinking = false;
        opts.includeTools = false;
        break;
      case '--expand-thinking':
        opts.expandThinking = true;
        break;
      case '--expand-tools':
        opts.expandTools = true;
        break;
      case '--no-embed-images':
        opts.embedImages = false;
        break;
      case '--cdn':
        opts.cdn = true;
        break;
      case '--theme': {
        const t = next().toLowerCase();
        if (!['auto', 'light', 'dark'].includes(t)) {
          throw new Error(`Invalid --theme: ${t} (expected auto|light|dark)`);
        }
        opts.theme = t;
        break;
      }
      case '--title':
        opts.title = next();
        break;
      case '--subtitle':
        opts.subtitle = next();
        break;
      case '--format':
      case '-f': {
        const fmt = next().toLowerCase();
        const normalized = fmt === 'markdown' ? 'md' : fmt;
        if (!['html', 'md', 'json'].includes(normalized)) {
          throw new Error(`Invalid --format: ${fmt} (expected html|md|json)`);
        }
        opts.format = normalized;
        break;
      }
      case '--batch':
        opts.batch = next();
        break;
      case '--no-index':
        opts.batchIndex = false;
        break;
      case '--out':
      case '-o':
        opts.out = next();
        break;
      case '--out-dir':
        opts.outDir = next();
        break;
      case '--open':
        opts.open = true;
        break;
      default:
        throw new Error(`Unknown option: ${a}. Use --help for usage.`);
    }
  }
  return opts;
}

function printHelp() {
  console.log(`agy-html-exporter - Export Antigravity conversations or replies to standalone HTML

Usage:
  node export-html.mjs [options]

Conversation Selection:
  --conv, -c <id>       Conversation ID (defaults to ANTIGRAVITY_CONVERSATION_ID)
  --latest              Pick the most recently updated local conversation
  --search, -s <query>  Find conversation matching title/summary/first prompt
  --list, -l            List recent local conversations and exit

Scope Selection:
  --mode, -m <mode>     full | reply | range (auto-detected if omitted)
  --last-reply          Export only the latest completed assistant reply
  --turn, -t <n>        Export 1-indexed turn N
  --from <n> --to <n>   Export inclusive 1-indexed turn range
  --reply-only          Show only assistant final reply (default)
  --with-prompt         Include user prompts alongside replies
  --with-thinking       Include collapsible thinking blocks (implies --with-prompt)
  --with-tools          Include collapsible tool call blocks (implies --with-prompt)
  --full-content        Shortcut for --with-prompt --with-thinking --with-tools
  --no-thinking         Omit thinking blocks completely
  --no-tools            Omit tool call/output blocks completely
  --minimal             Shortcut for --no-thinking --no-tools
  --expand-thinking     Expand thinking blocks by default (default: collapsed)
  --expand-tools        Expand tool call blocks by default (default: collapsed)
  --no-embed-images     Do not inline local images as Base64 data URIs
  --cdn                 Auto-load KaTeX & Mermaid from CDN on open (default: on-demand button)
  --theme <mode>        auto | light | dark (default: auto)
  --format, -f <fmt>    html | md | json (default: html)
  --title <text>        Override document title
  --subtitle <text>     Optional subtitle shown below title
  --batch <id1,id2,...> Batch export multiple conversations + index.html
  --no-index            Skip generating index.html during --batch

Output:
  --out, -o <file>      Exact output HTML file path
  --out-dir <dir>       Output directory (default: ~/Downloads/agy-exports)
  --open                Open the generated HTML file in the default browser
  --help, -h            Show this help message
`);
}

// ---------------------------------------------------------------------------
// ConversationService (optional metadata lookup)
// ---------------------------------------------------------------------------

async function callConversationService(method, body) {
  const addr = process.env.ANTIGRAVITY_LS_ADDRESS;
  const token = process.env.ANTIGRAVITY_CSRF_TOKEN;
  if (!addr || !token) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(`http://${addr}/product.v1.ConversationService/${method}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Connect-Protocol-Version': '1',
        'x-antigravity-csrf-token': token,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function getTranscriptPath(convId) {
  const logsDir = path.join(BRAIN_DIR, convId, '.system_generated', 'logs');
  const fullPath = path.join(logsDir, 'transcript_full.jsonl');
  if (fs.existsSync(fullPath)) return fullPath;
  const compactPath = path.join(logsDir, 'transcript.jsonl');
  if (fs.existsSync(compactPath)) return compactPath;
  return null;
}

function peekFirstPrompt(transcriptPath) {
  try {
    const fd = fs.openSync(transcriptPath, 'r');
    const buf = Buffer.alloc(65536);
    const bytesRead = fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    const chunk = buf.subarray(0, bytesRead).toString('utf8');
    const lines = chunk.split(/\r?\n/);
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const obj = JSON.parse(line);
        if (obj.type === 'USER_INPUT' || obj.source === 'USER_EXPLICIT') {
          return extractUserRequest(obj.content || '').replace(/\s+/g, ' ').trim();
        }
      } catch {
        // Line may be truncated inside peek buffer; skip.
      }
    }
  } catch {
    // Ignore read errors.
  }
  return '';
}

async function listLocalConversations(limit = 30) {
  const metaMap = new Map();
  const apiRes = await callConversationService('ListConversations', { pageSize: 100, includeArchived: true });
  if (apiRes && Array.isArray(apiRes.conversations)) {
    for (const c of apiRes.conversations) {
      metaMap.set(c.id, c);
    }
  }

  let entries = [];
  try {
    entries = fs.readdirSync(BRAIN_DIR, { withFileTypes: true });
  } catch {
    return [];
  }

  const results = [];
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const convId = ent.name;
    const tp = getTranscriptPath(convId);
    if (!tp) continue;
    let stat;
    try {
      stat = fs.statSync(tp);
    } catch {
      continue;
    }
    const meta = metaMap.get(convId);
    const apiTitle = meta?.annotations?.title || meta?.state?.summary || '';
    const firstPrompt = apiTitle ? '' : peekFirstPrompt(tp);
    // Skip subagent/internal logs that have no API metadata and no explicit user input
    if (!meta && !firstPrompt) continue;
    const title = apiTitle || truncate(firstPrompt, 60) || convId;
    const updateTime = meta?.state?.updateTime || stat.mtime.toISOString();
    results.push({
      id: convId,
      title,
      updateTime,
      mtimeMs: Date.parse(updateTime) || stat.mtimeMs,
      sizeBytes: stat.size,
      transcriptPath: tp,
      meta: meta || null,
    });
  }

  results.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return results.slice(0, limit);
}

// ---------------------------------------------------------------------------
// Transcript Parsing & Turn Grouping
// ---------------------------------------------------------------------------

function extractUserRequest(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const match = raw.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/);
  let text = match ? match[1] : raw;
  text = text
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/g, '')
    .replace(/<USER_SETTINGS_CHANGE>[\s\S]*?<\/USER_SETTINGS_CHANGE>/g, '')
    .replace(/<SYSTEM_MESSAGE>[\s\S]*?<\/SYSTEM_MESSAGE>/g, '')
    .replace(/<EPHEMERAL_MESSAGE>[\s\S]*?<\/EPHEMERAL_MESSAGE>/g, '');
  return text.trim();
}

function unquoteJsonArg(val) {
  if (typeof val !== 'string') return val;
  const trimmed = val.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return val;
    }
  }
  return val;
}

function formatToolArgs(args) {
  if (!args || typeof args !== 'object') return String(args ?? '');
  const cleaned = {};
  for (const [k, v] of Object.entries(args)) {
    cleaned[k] = unquoteJsonArg(v);
  }
  return JSON.stringify(cleaned, null, 2);
}

function summarizeToolArgs(name, args) {
  if (!args || typeof args !== 'object') return '';
  const preferred = ['toolSummary', 'Path', 'path', 'CommandLine', 'query', 'queries', 'pattern', 'Url', 'url', 'Recipient', 'Role'];
  for (const k of preferred) {
    if (args[k] !== undefined && args[k] !== null) {
      const v = unquoteJsonArg(args[k]);
      const str = typeof v === 'string' ? v : JSON.stringify(v);
      if (str.trim()) return truncate(str.replace(/\s+/g, ' ').trim(), 90);
    }
  }
  const firstKey = Object.keys(args)[0];
  if (firstKey) {
    const v = unquoteJsonArg(args[firstKey]);
    const str = typeof v === 'string' ? v : JSON.stringify(v);
    return `${firstKey}: ${truncate(str.replace(/\s+/g, ' ').trim(), 70)}`;
  }
  return '';
}

function cleanToolOutput(raw) {
  if (raw === null || raw === undefined) return '';
  let text = typeof raw === 'string' ? raw : JSON.stringify(raw, null, 2);
  // Strip noisy Created At / Completed At header lines added by harness
  text = text.replace(/^Created At: [^\r\n]+\r?\nCompleted At: [^\r\n]+\r?\n/, '');
  return text.trimEnd();
}

function parseTranscript(transcriptPath) {
  const raw = fs.readFileSync(transcriptPath, 'utf8');
  const lines = raw.split(/\r?\n/);
  const steps = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      steps.push(JSON.parse(line));
    } catch {
      // Skip malformed line gracefully
    }
  }

  const turns = [];
  let current = null;
  let pendingToolQueue = [];

  for (const step of steps) {
    const isUser = step.type === 'USER_INPUT' || step.source === 'USER_EXPLICIT';
    if (isUser) {
      if (current) turns.push(current);
      current = {
        index: turns.length + 1,
        userText: extractUserRequest(step.content || ''),
        userTime: step.created_at || '',
        userMedia: Array.isArray(step.media) ? step.media : [],
        activity: [], // ordered entries: thinking | tool | note | system
        replyCandidates: [], // { text, model, created_at, input_tokens, output_tokens, cache_read_tokens }
        models: new Set(),
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        lastTime: step.created_at || '',
      };
      pendingToolQueue = [];
      continue;
    }

    // Steps before any USER_INPUT are ignored unless needed
    if (!current) continue;

    if (step.created_at) current.lastTime = step.created_at;

    if (step.type === 'PLANNER_RESPONSE') {
      if (step.model) current.models.add(step.model);
      if (typeof step.input_tokens === 'number') current.inputTokens += step.input_tokens;
      if (typeof step.output_tokens === 'number') current.outputTokens += step.output_tokens;
      if (typeof step.cache_read_tokens === 'number') current.cacheReadTokens += step.cache_read_tokens;

      if (step.thinking && String(step.thinking).trim()) {
        current.activity.push({
          kind: 'thinking',
          text: String(step.thinking).trim(),
          created_at: step.created_at || '',
          model: step.model || '',
        });
      }

      const content = typeof step.content === 'string' ? step.content.trim() : '';
      const hasTools = Array.isArray(step.tool_calls) && step.tool_calls.length > 0;

      if (content) {
        current.replyCandidates.push({
          text: content,
          model: step.model || '',
          created_at: step.created_at || '',
          input_tokens: step.input_tokens,
          output_tokens: step.output_tokens,
          cache_read_tokens: step.cache_read_tokens,
          activityIndex: current.activity.length,
        });
        if (hasTools) {
          // Will also be noted in activity if later reply supersedes it
          current.activity.push({
            kind: 'note',
            text: content,
            created_at: step.created_at || '',
            model: step.model || '',
          });
        }
      }

      if (hasTools) {
        for (const tc of step.tool_calls) {
          const item = {
            kind: 'tool',
            name: tc.name || 'tool',
            args: tc.args || {},
            summary: summarizeToolArgs(tc.name || 'tool', tc.args || {}),
            formattedArgs: formatToolArgs(tc.args || {}),
            output: null,
            exitCode: null,
            error: null,
            media: [],
            created_at: step.created_at || '',
          };
          current.activity.push(item);
          pendingToolQueue.push(item);
        }
      }
      continue;
    }

    if (step.type === 'GENERIC' && step.source === 'MODEL') {
      const outputText = cleanToolOutput(step.content);
      const target = pendingToolQueue.shift();
      if (target) {
        target.output = outputText;
        if (step.exit_code !== undefined && step.exit_code !== null) target.exitCode = step.exit_code;
        if (step.error) target.error = typeof step.error === 'string' ? step.error : JSON.stringify(step.error);
        if (Array.isArray(step.media)) target.media = step.media;
      } else if (outputText) {
        current.activity.push({
          kind: 'tool',
          name: 'result',
          args: {},
          summary: truncate(outputText.replace(/\s+/g, ' ').trim(), 90),
          formattedArgs: '',
          output: outputText,
          exitCode: step.exit_code ?? null,
          error: step.error ? (typeof step.error === 'string' ? step.error : JSON.stringify(step.error)) : null,
          media: Array.isArray(step.media) ? step.media : [],
          created_at: step.created_at || '',
        });
      }
      continue;
    }

    if (step.type === 'SYSTEM_MESSAGE' || step.type === 'CHECKPOINT') {
      const msg = typeof step.content === 'string' ? step.content.trim() : '';
      if (msg) {
        current.activity.push({
          kind: 'system',
          label: step.type === 'CHECKPOINT' ? 'Checkpoint' : 'System Message',
          text: msg,
          created_at: step.created_at || '',
        });
      }
    }
  }

  if (current) turns.push(current);

  // Finalize each turn's finalReply & strip duplicated note if it became finalReply
  for (const t of turns) {
    const finalCandidate = t.replyCandidates.length > 0
      ? t.replyCandidates[t.replyCandidates.length - 1]
      : null;
    t.finalReply = finalCandidate ? finalCandidate.text : '';
    t.finalReplyTime = finalCandidate ? finalCandidate.created_at : t.lastTime;
    t.finalReplyModel = finalCandidate ? finalCandidate.model : '';
    if (finalCandidate) {
      t.activity = t.activity.filter((a) => !(a.kind === 'note' && a.text === finalCandidate.text && a.created_at === finalCandidate.created_at));
    }
    t.models = Array.from(t.models);
  }

  return turns;
}

// ---------------------------------------------------------------------------
// Image Embedding Helper
// ---------------------------------------------------------------------------

const MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
};

function createImageEmbedder(enabled) {
  let usedBytes = 0;
  const embeddedCount = { embedded: 0, skipped: 0 };
  const cache = new Map();

  function resolveLocalPath(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return null;
    let p = rawUrl.trim();
    if (/^https?:\/\//i.test(p) || /^data:/i.test(p)) return null;
    if (/^file:\/\//i.test(p)) {
      p = p.replace(/^file:\/\//i, '');
      try { p = decodeURIComponent(p); } catch { /* keep */ }
      if (/^\/[A-Za-z]:/.test(p)) p = p.slice(1);
    }
    // Check Windows absolute path or POSIX absolute path
    if (!path.isAbsolute(p)) return null;
    return p;
  }

  function resolveSrc(rawUrl) {
    if (!enabled) return rawUrl;
    const localPath = resolveLocalPath(rawUrl);
    if (!localPath) return rawUrl;
    if (cache.has(localPath)) return cache.get(localPath);

    const ext = path.extname(localPath).toLowerCase();
    const mime = MIME_BY_EXT[ext];
    if (!mime) return rawUrl;

    try {
      const stat = fs.statSync(localPath);
      if (!stat.isFile() || stat.size > MAX_IMAGE_BYTES || usedBytes + stat.size > MAX_TOTAL_IMAGE_BYTES) {
        embeddedCount.skipped++;
        cache.set(localPath, rawUrl);
        return rawUrl;
      }
      const data = fs.readFileSync(localPath);
      usedBytes += data.length;
      const uri = `data:${mime};base64,${data.toString('base64')}`;
      embeddedCount.embedded++;
      cache.set(localPath, uri);
      return uri;
    } catch {
      embeddedCount.skipped++;
      cache.set(localPath, rawUrl);
      return rawUrl;
    }
  }

  return { resolveSrc, stats: embeddedCount };
}

// ---------------------------------------------------------------------------
// Offline Syntax Highlighter (single-pass regex tokenizer)
// ---------------------------------------------------------------------------

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeAttr(str) {
  return escapeHtml(str);
}

const LANG_ALIASES = {
  js: 'js', javascript: 'js', mjs: 'js', cjs: 'js', jsx: 'js',
  ts: 'js', typescript: 'js', tsx: 'js',
  json: 'json', jsonc: 'json',
  py: 'py', python: 'py',
  ps1: 'ps1', powershell: 'ps1', pwsh: 'ps1',
  sh: 'sh', bash: 'sh', shell: 'sh', zsh: 'sh',
  html: 'html', htm: 'html', xml: 'html', svg: 'html',
  css: 'css', scss: 'css', less: 'css',
  sql: 'sql',
  yaml: 'yaml', yml: 'yaml',
  md: 'md', markdown: 'md',
};

const KEYWORDS = {
  js: /\b(?:async|await|break|case|catch|class|const|continue|debugger|default|delete|do|else|export|extends|false|finally|for|from|function|if|import|in|instanceof|let|new|null|of|return|static|super|switch|this|throw|true|try|typeof|undefined|var|void|while|yield|interface|type|enum|implements|readonly|as)\b/,
  py: /\b(?:and|as|assert|async|await|break|class|continue|def|del|elif|else|except|False|finally|for|from|global|if|import|in|is|lambda|None|nonlocal|not|or|pass|raise|return|True|try|while|with|yield)\b/,
  ps1: /\b(?:begin|break|catch|class|continue|data|do|dynamicparam|else|elseif|end|exit|filter|finally|for|foreach|from|function|if|in|param|process|return|switch|throw|trap|try|until|using|var|while|where)\b/i,
  sh: /\b(?:if|then|else|elif|fi|for|while|until|do|done|case|esac|function|in|return|exit|export|local|readonly|unset|source|true|false)\b/,
  sql: /\b(?:SELECT|FROM|WHERE|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CREATE|TABLE|DROP|ALTER|JOIN|LEFT|RIGHT|INNER|OUTER|ON|AS|AND|OR|NOT|NULL|IS|IN|ORDER|BY|GROUP|HAVING|LIMIT|OFFSET|DISTINCT|UNION|ALL|INDEX|PRIMARY|KEY|FOREIGN|REFERENCES|CASE|WHEN|THEN|ELSE|END|COUNT|SUM|AVG|MIN|MAX)\b/i,
};

function highlightCode(code, langRaw) {
  const lang = LANG_ALIASES[(langRaw || '').toLowerCase()] || '';
  if (!lang || code.length > 60000) return escapeHtml(code);

  let pattern;
  let classify;

  if (lang === 'js') {
    pattern = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*(?=\s*\()|\b(?:async|await|break|case|catch|class|const|continue|debugger|default|delete|do|else|export|extends|false|finally|for|from|function|if|import|in|instanceof|let|new|null|of|return|static|super|switch|this|throw|true|try|typeof|undefined|var|void|while|yield|interface|type|enum|implements|readonly|as)\b)/g;
    classify = (tok) => {
      if (tok.startsWith('//') || tok.startsWith('/*')) return 'tok-c';
      if (tok[0] === '"' || tok[0] === "'" || tok[0] === '`') return 'tok-s';
      if (/^\d/.test(tok)) return 'tok-n';
      if (KEYWORDS.js.test(tok)) return 'tok-k';
      return 'tok-f';
    };
  } else if (lang === 'json') {
    pattern = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"(?=\s*:)|"(?:\\.|[^"\\])*"|\b(?:true|false|null)\b|-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)/g;
    classify = (tok, nextChar) => {
      if (tok.startsWith('//') || tok.startsWith('/*')) return 'tok-c';
      if (tok[0] === '"') return nextChar === ':' ? 'tok-p' : 'tok-s';
      if (tok === 'true' || tok === 'false' || tok === 'null') return 'tok-k';
      return 'tok-n';
    };
  } else if (lang === 'py') {
    pattern = /(#[^\n]*|"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b\d+(?:\.\d+)?\b|@\w+|\b(?:and|as|assert|async|await|break|class|continue|def|del|elif|else|except|False|finally|for|from|global|if|import|in|is|lambda|None|nonlocal|not|or|pass|raise|return|True|try|while|with|yield)\b)/g;
    classify = (tok) => {
      if (tok.startsWith('#')) return 'tok-c';
      if (tok[0] === '"' || tok[0] === "'") return 'tok-s';
      if (tok[0] === '@') return 'tok-f';
      if (/^\d/.test(tok)) return 'tok-n';
      return 'tok-k';
    };
  } else if (lang === 'ps1') {
    pattern = /(#[^\n]*|"(?:`.|[^"`])*"|'(?:''|[^'])*'|\$[A-Za-z_][\w:]*|-[A-Za-z][\w-]*|\b\d+(?:\.\d+)?\b|\b(?:begin|break|catch|class|continue|data|do|dynamicparam|else|elseif|end|exit|filter|finally|for|foreach|from|function|if|in|param|process|return|switch|throw|trap|try|until|using|var|while|where)\b)/gi;
    classify = (tok) => {
      if (tok.startsWith('#')) return 'tok-c';
      if (tok[0] === '"' || tok[0] === "'") return 'tok-s';
      if (tok[0] === '$') return 'tok-p';
      if (tok[0] === '-') return 'tok-f';
      if (/^\d/.test(tok)) return 'tok-n';
      return 'tok-k';
    };
  } else if (lang === 'sh') {
    pattern = /(#[^\n]*|"(?:\\.|[^"\\])*"|'[^']*'|\$\{?[A-Za-z_]\w*\}?|\b\d+\b|\b(?:if|then|else|elif|fi|for|while|until|do|done|case|esac|function|in|return|exit|export|local|readonly|unset|source|true|false)\b)/g;
    classify = (tok) => {
      if (tok.startsWith('#')) return 'tok-c';
      if (tok[0] === '"' || tok[0] === "'") return 'tok-s';
      if (tok[0] === '$') return 'tok-p';
      if (/^\d/.test(tok)) return 'tok-n';
      return 'tok-k';
    };
  } else if (lang === 'sql') {
    pattern = /(--[^\n]*|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|\b\d+(?:\.\d+)?\b|\b(?:SELECT|FROM|WHERE|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CREATE|TABLE|DROP|ALTER|JOIN|LEFT|RIGHT|INNER|OUTER|ON|AS|AND|OR|NOT|NULL|IS|IN|ORDER|BY|GROUP|HAVING|LIMIT|OFFSET|DISTINCT|UNION|ALL|INDEX|PRIMARY|KEY|FOREIGN|REFERENCES|CASE|WHEN|THEN|ELSE|END|COUNT|SUM|AVG|MIN|MAX)\b)/gi;
    classify = (tok) => {
      if (tok.startsWith('--') || tok.startsWith('/*')) return 'tok-c';
      if (tok[0] === "'") return 'tok-s';
      if (/^\d/.test(tok)) return 'tok-n';
      return 'tok-k';
    };
  } else if (lang === 'html') {
    pattern = /(<!--[\s\S]*?-->|<\/?[A-Za-z][\w:-]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/g;
    classify = (tok) => {
      if (tok.startsWith('<!--')) return 'tok-c';
      if (tok[0] === '<') return 'tok-k';
      return 'tok-s';
    };
  } else if (lang === 'css') {
    pattern = /(\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|#[0-9a-fA-F]{3,8}\b|--[\w-]+|\b\d+(?:\.\d+)?(?:px|rem|em|%|vh|vw|ms|s|deg|fr)?\b|[a-z-]+(?=\s*:))/g;
    classify = (tok) => {
      if (tok.startsWith('/*')) return 'tok-c';
      if (tok[0] === '"' || tok[0] === "'") return 'tok-s';
      if (tok.startsWith('--')) return 'tok-p';
      if (tok[0] === '#' || /^\d/.test(tok)) return 'tok-n';
      return 'tok-k';
    };
  } else if (lang === 'yaml') {
    pattern = /(#[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|^[ \t]*[\w.-]+(?=\s*:)|\b(?:true|false|null|yes|no)\b|\b\d+(?:\.\d+)?\b)/gm;
    classify = (tok) => {
      if (tok.startsWith('#')) return 'tok-c';
      if (tok[0] === '"' || tok[0] === "'") return 'tok-s';
      if (/^(?:true|false|null|yes|no)$/.test(tok)) return 'tok-k';
      if (/^\d/.test(tok)) return 'tok-n';
      return 'tok-p';
    };
  } else {
    return escapeHtml(code);
  }

  let out = '';
  let last = 0;
  let m;
  while ((m = pattern.exec(code)) !== null) {
    if (m.index > last) out += escapeHtml(code.slice(last, m.index));
    const tok = m[0];
    // For JSON key detection, peek past whitespace
    let nextChar = '';
    if (lang === 'json' && tok[0] === '"') {
      const rest = code.slice(m.index + tok.length).match(/^\s*(.)/);
      nextChar = rest ? rest[1] : '';
    }
    const cls = classify(tok, nextChar);
    out += `<span class="${cls}">${escapeHtml(tok)}</span>`;
    last = m.index + tok.length;
  }
  if (last < code.length) out += escapeHtml(code.slice(last));
  return out;
}

// ---------------------------------------------------------------------------
// Markdown Renderer (Zero Dependency, XSS-safe)
// ---------------------------------------------------------------------------

function sanitizeHref(raw) {
  const url = String(raw || '').trim();
  if (!url) return '#';
  if (/^(https?:|file:|mailto:|conversation:|#)/i.test(url)) return url;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(url)) return '#'; // block javascript:, vbscript:, data:
  return url;
}

function renderMarkdown(md, ctx) {
  if (!md) return '';
  const source = String(md).replace(/\r\n/g, '\n');

  const placeholders = [];
  const hold = (html) => {
    const token = `\x00PH${placeholders.length}\x00`;
    placeholders.push(html);
    return token;
  };

  // 1. Extract fenced code blocks (supports 3+ backticks or tildes)
  let text = source.replace(
    /^([ \t]*)(`{3,}|~{3,})([^\n]*)\n([\s\S]*?)\n\1\2[ \t]*$/gm,
    (_, _indent, _fence, info, body) => {
      const lang = info.trim().split(/\s+/)[0] || '';
      if (lang.toLowerCase() === 'mermaid') {
        ctx.hasMermaid = true;
        return hold(
          `<div class="mermaid-block" data-source="${escapeAttr(body)}">` +
            `<div class="code-header"><span class="code-lang">mermaid</span>` +
            `<button class="copy-btn" type="button" data-copy-mermaid>复制</button></div>` +
            `<div class="mermaid-render"><pre class="mermaid-source"><code>${escapeHtml(body)}</code></pre></div>` +
          `</div>`
        );
      }
      const label = lang ? escapeHtml(lang) : 'text';
      return hold(
        `<div class="code-block">` +
          `<div class="code-header"><span class="code-lang">${label}</span>` +
          `<button class="copy-btn" type="button" data-copy-code>复制</button></div>` +
          `<pre><code class="lang-${escapeAttr(lang.toLowerCase())}">${highlightCode(body, lang)}</code></pre>` +
        `</div>`
      );
    }
  );

  // 2. Extract display math blocks ($$...$$ and \[...\])
  text = text.replace(/\$\$([\s\S]+?)\$\$/g, (_, tex) => {
    ctx.hasMath = true;
    return hold(`<div class="math-display" data-tex="${escapeAttr(tex.trim())}">$$${escapeHtml(tex.trim())}$$</div>`);
  });
  text = text.replace(/\\\[([\s\S]+?)\\\]/g, (_, tex) => {
    ctx.hasMath = true;
    return hold(`<div class="math-display" data-tex="${escapeAttr(tex.trim())}">\\[${escapeHtml(tex.trim())}\\]</div>`);
  });

  // Helper for inline markdown
  function renderInline(line) {
    const inlinePH = [];
    const holdInline = (html) => {
      const tok = `\x01IP${inlinePH.length}\x01`;
      inlinePH.push(html);
      return tok;
    };

    // Preserve block placeholders
    let s = line.replace(/\x00PH\d+\x00/g, (m) => holdInline(m));

    // Inline code spans (supports single or double backticks)
    s = s.replace(/(`+)([\s\S]*?)\1/g, (_, _ticks, code) => {
      return holdInline(`<code>${escapeHtml(code)}</code>`);
    });

    // Inline math: \(...\)
    s = s.replace(/\\\((.+?)\\\)/g, (_, tex) => {
      ctx.hasMath = true;
      return holdInline(`<span class="math-inline" data-tex="${escapeAttr(tex.trim())}">\\(${escapeHtml(tex.trim())}\\)</span>`);
    });

    // Escaped literal dollar \$
    s = s.replace(/\\\$/g, () => holdInline('$'));

    // Inline math: $...$ (avoid currency like "$100 and $200")
    s = s.replace(/(^|[^\\\w])\$([^\s$](?:[^$\n]*?[^\s$])?)\$(?!\w|\d)/g, (full, prefix, tex) => {
      // Skip if looks like plain money amount
      if (/^\d[\d,.]*$/.test(tex.trim())) return full;
      ctx.hasMath = true;
      return `${prefix}${holdInline(`<span class="math-inline" data-tex="${escapeAttr(tex.trim())}">$${escapeHtml(tex.trim())}$</span>`)}`;
    });

    // Images ![alt](url)
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g, (_, alt, rawUrl, titleAttr) => {
      const resolved = ctx.imageEmbedder.resolveSrc(rawUrl);
      const safe = /^data:image\//i.test(resolved) ? resolved : sanitizeHref(resolved);
      const titleHtml = titleAttr ? ` title="${escapeAttr(titleAttr)}"` : '';
      return holdInline(`<img src="${escapeAttr(safe)}" alt="${escapeAttr(alt)}"${titleHtml} loading="lazy">`);
    });

    // Links [text](url)
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g, (_, label, rawUrl, titleAttr) => {
      const safe = sanitizeHref(rawUrl);
      const isExt = /^https?:\/\//i.test(safe);
      const extra = isExt ? ' target="_blank" rel="noopener noreferrer"' : '';
      const titleHtml = titleAttr ? ` title="${escapeAttr(titleAttr)}"` : '';
      return holdInline(`<a href="${escapeAttr(safe)}"${titleHtml}${extra}>${escapeHtml(label)}</a>`);
    });

    // Escape remaining raw HTML
    s = escapeHtml(s);

    // Bold, italic, strikethrough
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>');
    s = s.replace(/(?<!\w)\*([^*\n]+)\*(?!\w)/g, '<em>$1</em>');
    s = s.replace(/(?<!\w)_([^_\n]+)_(?!\w)/g, '<em>$1</em>');
    s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');

    // Bare URLs (avoid already-held anchors)
    s = s.replace(/(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/g, (url) => {
      return `<a href="${escapeAttr(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a>`;
    });

    // Restore inline placeholders
    s = s.replace(/\x01IP(\d+)\x01/g, (_, idx) => inlinePH[Number(idx)]);
    return s;
  }

  // 3. Parse block structure line by line
  const lines = text.split('\n');
  const out = [];
  let i = 0;

  function isTableSeparator(line) {
    return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line) ||
      /^\s*\|?\s*:?-{3,}:?\s*\|\s*$/.test(line);
  }

  function splitTableRow(line) {
    let trimmed = line.trim();
    if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
    if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
    return trimmed.split('|').map((cell) => cell.trim());
  }

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Standalone placeholder block (code fence / mermaid / display math)
    if (/^\x00PH\d+\x00$/.test(trimmed)) {
      out.push(trimmed);
      i++;
      continue;
    }

    // Horizontal rule
    if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
      out.push('<hr>');
      i++;
      continue;
    }

    // ATX Headings
    const hMatch = line.match(/^(#{1,6})\s+(.+?)\s*#*$/);
    if (hMatch) {
      const level = hMatch[1].length;
      const rawTitle = hMatch[2];
      const id = `h-${ctx.turnIndex}-${ctx.headings.length + 1}`;
      const plainTitle = rawTitle.replace(/[`*_~]/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();
      if (level <= 3) ctx.headings.push({ level, id, text: plainTitle });
      out.push(`<h${level} id="${id}">${renderInline(rawTitle)}</h${level}>`);
      i++;
      continue;
    }

    // Blockquote / GitHub Alert
    if (/^>\s?/.test(trimmed)) {
      const bqLines = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        bqLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      const alertMatch = bqLines[0]?.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i);
      if (alertMatch) {
        const kind = alertMatch[1].toLowerCase();
        const rest = [alertMatch[2], ...bqLines.slice(1)].filter((x, idx) => idx > 0 || x.trim()).join('\n');
        const labels = { note: 'NOTE', tip: 'TIP', important: 'IMPORTANT', warning: 'WARNING', caution: 'CAUTION' };
        out.push(
          `<div class="alert alert-${kind}">` +
            `<div class="alert-title">${labels[kind]}</div>` +
            `<div class="alert-body">${renderMarkdown(rest, ctx)}</div>` +
          `</div>`
        );
      } else {
        out.push(`<blockquote>${renderMarkdown(bqLines.join('\n'), ctx)}</blockquote>`);
      }
      continue;
    }

    // GFM Table
    if (i + 1 < lines.length && line.includes('|') && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(line);
      const sepCells = splitTableRow(lines[i + 1]);
      const aligns = sepCells.map((c) => {
        if (c.startsWith(':') && c.endsWith(':')) return 'center';
        if (c.endsWith(':')) return 'right';
        return 'left';
      });
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      let tbl = '<div class="table-wrap"><table><thead><tr>';
      headers.forEach((h, idx) => {
        const al = aligns[idx] || 'left';
        tbl += `<th style="text-align:${al}">${renderInline(h)}</th>`;
      });
      tbl += '</tr></thead><tbody>';
      for (const row of rows) {
        tbl += '<tr>';
        headers.forEach((_, idx) => {
          const al = aligns[idx] || 'left';
          tbl += `<td style="text-align:${al}">${renderInline(row[idx] ?? '')}</td>`;
        });
        tbl += '</tr>';
      }
      tbl += '</tbody></table></div>';
      out.push(tbl);
      continue;
    }

    // Unordered / Ordered / Task Lists (supports simple nesting)
    const listMatch = line.match(/^([ \t]*)([-*+]|\d+\.)\s+(.*)$/);
    if (listMatch) {
      const listLines = [];
      while (i < lines.length) {
        const cur = lines[i];
        if (!cur.trim()) {
          // Stop if next non-empty line isn't a list item or indented continuation
          let j = i + 1;
          while (j < lines.length && !lines[j].trim()) j++;
          if (j < lines.length && /^([ \t]*)([-*+]|\d+\.)\s+/.test(lines[j])) {
            i = j;
            continue;
          }
          break;
        }
        if (/^([ \t]*)([-*+]|\d+\.)\s+/.test(cur) || /^[ \t]{2,}\S/.test(cur)) {
          listLines.push(cur);
          i++;
        } else {
          break;
        }
      }
      out.push(renderList(listLines, renderInline));
      continue;
    }

    // Paragraph
    const paraLines = [];
    while (i < lines.length) {
      const cur = lines[i];
      const ct = cur.trim();
      if (!ct) break;
      if (/^\x00PH\d+\x00$/.test(ct)) break;
      if (/^(#{1,6})\s+/.test(cur)) break;
      if (/^>\s?/.test(ct)) break;
      if (/^(?:---+|\*\*\*+|___+)$/.test(ct)) break;
      if (/^([ \t]*)([-*+]|\d+\.)\s+/.test(cur)) break;
      if (i + 1 < lines.length && cur.includes('|') && isTableSeparator(lines[i + 1])) break;
      paraLines.push(cur);
      i++;
    }
    out.push(`<p>${paraLines.map((l) => renderInline(l)).join('<br>')}</p>`);
  }

  let html = out.join('\n');
  // Restore block placeholders (run twice just in case nested inside alerts/blockquotes)
  html = html.replace(/\x00PH(\d+)\x00/g, (_, idx) => placeholders[Number(idx)]);
  html = html.replace(/\x00PH(\d+)\x00/g, (_, idx) => placeholders[Number(idx)]);
  return html;
}

function renderList(lines, renderInline) {
  const stack = []; // [{ indent, tag }]
  const parts = [];

  for (const raw of lines) {
    const m = raw.match(/^([ \t]*)([-*+]|\d+\.)\s+(.*)$/);
    if (!m) {
      // Continuation text for previous item
      if (parts.length > 0 && parts[parts.length - 1].endsWith('</li>')) {
        parts[parts.length - 1] = parts[parts.length - 1].slice(0, -5) + '<br>' + renderInline(raw.trim()) + '</li>';
      }
      continue;
    }
    const indent = m[1].replace(/\t/g, '  ').length;
    const tag = /^\d+\.$/.test(m[2]) ? 'ol' : 'ul';
    let itemBody = m[3];
    const taskMatch = itemBody.match(/^\[([ xX])\]\s+(.*)$/);
    if (taskMatch) {
      const checked = taskMatch[1].toLowerCase() === 'x';
      itemBody = `<label class="task-item"><input type="checkbox" disabled${checked ? ' checked' : ''}><span>${renderInline(taskMatch[2])}</span></label>`;
    } else {
      itemBody = renderInline(itemBody);
    }

    while (stack.length > 0 && indent < stack[stack.length - 1].indent) {
      const popped = stack.pop();
      parts.push(`</${popped.tag}>`);
    }
    if (stack.length === 0 || indent > stack[stack.length - 1].indent) {
      stack.push({ indent, tag });
      parts.push(`<${tag}>`);
    } else if (stack[stack.length - 1].tag !== tag) {
      const popped = stack.pop();
      parts.push(`</${popped.tag}>`);
      stack.push({ indent, tag });
      parts.push(`<${tag}>`);
    }
    parts.push(`<li>${itemBody}</li>`);
  }

  while (stack.length > 0) {
    parts.push(`</${stack.pop().tag}>`);
  }
  return parts.join('\n');
}

// ---------------------------------------------------------------------------
// Formatting Helpers
// ---------------------------------------------------------------------------

function truncate(str, maxLen) {
  if (!str) return '';
  if (str.length <= maxLen) return str;
  return str.slice(0, Math.max(1, maxLen - 1)).trimEnd() + '…';
}

function formatLocalTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function slugify(str) {
  const cleaned = String(str || 'export')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  return cleaned || 'conversation';
}

function timestampForFile() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

// ---------------------------------------------------------------------------
// HTML Builder
// ---------------------------------------------------------------------------

function renderMediaList(media, imageEmbedder) {
  if (!Array.isArray(media) || media.length === 0) return '';
  const items = [];
  for (const m of media) {
    const rawPath = typeof m === 'string' ? m : (m?.path || m?.uri || m?.url || '');
    if (!rawPath) continue;
    const resolved = imageEmbedder.resolveSrc(rawPath);
    if (/^data:image\//i.test(resolved) || /\.(png|jpe?g|webp|gif|svg)$/i.test(rawPath)) {
      const safe = /^data:image\//i.test(resolved) ? resolved : sanitizeHref(resolved);
      items.push(`<figure class="media-card"><img src="${escapeAttr(safe)}" alt="${escapeAttr(path.basename(rawPath))}" loading="lazy"></figure>`);
    }
  }
  return items.length ? `<div class="media-grid">${items.join('')}</div>` : '';
}

function buildHtml(data) {
  const {
    title,
    subtitle,
    convId,
    scopeLabel,
    turns,
    opts,
    exportedAt,
    allModels,
    totalTokens,
    totalThinkingCount,
    totalToolCount,
    hasMath,
    hasMermaid,
    tocItems,
    fullMarkdown,
    turnMarkdownMap,
  } = data;

  const showThinkingToggle = opts.includeThinking && totalThinkingCount > 0;
  const showToolsToggle = opts.includeTools && totalToolCount > 0;
  const showToc = tocItems.length > 0;
  const initialThemeAttr = opts.theme === 'auto' ? '' : ` data-theme="${opts.theme}"`;
  const cdnScriptBlock = opts.cdn && (hasMath || hasMermaid)
    ? `<script>window.addEventListener('DOMContentLoaded', () => { if (window.__agyEnhance) window.__agyEnhance(true); });</script>`
    : '';
  const needsEnhanceBtn = hasMath || hasMermaid;
  const rawPayloadJson = safeJsonForScript({
    convId,
    fullMarkdown: fullMarkdown || '',
    turns: turnMarkdownMap || {},
  });

  return `<!DOCTYPE html>
<html lang="zh-CN"${initialThemeAttr}>
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(title)}</title>
<style>
  :root {
    --bg: #f8fafc;
    --surface: #ffffff;
    --surface-muted: #f1f5f9;
    --surface-user: #eff6ff;
    --border: #e2e8f0;
    --border-strong: #cbd5e1;
    --text: #0f172a;
    --text-muted: #475569;
    --text-subtle: #64748b;
    --accent: #0284c7;
    --accent-soft: #e0f2fe;
    --user-accent: #2563eb;
    --code-bg: #f8fafc;
    --code-header: #eef2f6;
    --shadow: 0 1px 2px rgba(15, 23, 42, 0.05), 0 6px 20px rgba(15, 23, 42, 0.04);
    --tok-k: #0550ae;
    --tok-s: #0a3069;
    --tok-c: #6e7781;
    --tok-n: #cf222e;
    --tok-f: #8250df;
    --tok-p: #953800;
  }

  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) {
      --bg: #0b1120;
      --surface: #111827;
      --surface-muted: #1e293b;
      --surface-user: #13213c;
      --border: #1e293b;
      --border-strong: #334155;
      --text: #e2e8f0;
      --text-muted: #cbd5e1;
      --text-subtle: #94a3b8;
      --accent: #38bdf8;
      --accent-soft: rgba(56, 189, 248, 0.14);
      --user-accent: #60a5fa;
      --code-bg: #0f172a;
      --code-header: #162033;
      --shadow: 0 1px 2px rgba(0, 0, 0, 0.3), 0 10px 30px rgba(0, 0, 0, 0.25);
      --tok-k: #79c0ff;
      --tok-s: #a5d6ff;
      --tok-c: #8b949e;
      --tok-n: #ffa657;
      --tok-f: #d2a8ff;
      --tok-p: #7ee787;
    }
  }

  :root[data-theme="dark"] {
    --bg: #0b1120;
    --surface: #111827;
    --surface-muted: #1e293b;
    --surface-user: #13213c;
    --border: #1e293b;
    --border-strong: #334155;
    --text: #e2e8f0;
    --text-muted: #cbd5e1;
    --text-subtle: #94a3b8;
    --accent: #38bdf8;
    --accent-soft: rgba(56, 189, 248, 0.14);
    --user-accent: #60a5fa;
    --code-bg: #0f172a;
    --code-header: #162033;
    --shadow: 0 1px 2px rgba(0, 0, 0, 0.3), 0 10px 30px rgba(0, 0, 0, 0.25);
    --tok-k: #79c0ff;
    --tok-s: #a5d6ff;
    --tok-c: #8b949e;
    --tok-n: #ffa657;
    --tok-f: #d2a8ff;
    --tok-p: #7ee787;
  }

  * { box-sizing: border-box; }
  html { scroll-behavior: smooth; }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", Roboto, Helvetica, Arial, sans-serif;
    font-size: 15.5px;
    line-height: 1.72;
    -webkit-font-smoothing: antialiased;
  }

  /* Toolbar */
  .topbar {
    position: sticky;
    top: 0;
    z-index: 40;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 20px;
    background: color-mix(in srgb, var(--surface) 88%, transparent);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    border-bottom: 1px solid var(--border);
  }
  .topbar-left {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .brand-dot {
    width: 10px;
    height: 10px;
    border-radius: 999px;
    background: var(--accent);
    flex-shrink: 0;
  }
  .topbar-title {
    font-weight: 600;
    font-size: 14.5px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .scope-badge {
    flex-shrink: 0;
    font-size: 12px;
    color: var(--accent);
    background: var(--accent-soft);
    padding: 2px 8px;
    border-radius: 999px;
    font-weight: 500;
  }
  .topbar-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }
  .btn {
    appearance: none;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-muted);
    font-size: 12.5px;
    font-weight: 500;
    padding: 5px 10px;
    border-radius: 8px;
    cursor: pointer;
    transition: background .15s, border-color .15s, color .15s;
    white-space: nowrap;
  }
  .btn:hover {
    background: var(--surface-muted);
    border-color: var(--border-strong);
    color: var(--text);
  }
  .btn.active {
    background: var(--accent-soft);
    border-color: color-mix(in srgb, var(--accent) 45%, transparent);
    color: var(--accent);
  }

  /* Layout & Container */
  .container {
    max-width: 880px;
    margin: 0 auto;
    padding: 28px 20px 64px;
  }
  .hero {
    margin-bottom: 24px;
  }
  .hero h1 {
    margin: 0 0 8px;
    font-size: 26px;
    line-height: 1.3;
    letter-spacing: -0.01em;
  }
  .hero-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 16px;
    font-size: 13px;
    color: var(--text-subtle);
  }
  .hero-meta span strong { color: var(--text-muted); font-weight: 600; }

  /* Turn Cards */
  .turn {
    margin-bottom: 28px;
    scroll-margin-top: 72px;
  }
  .turn-divider {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 26px 0 14px;
    color: var(--text-subtle);
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .turn-divider::after {
    content: "";
    flex: 1;
    height: 1px;
    background: var(--border);
  }

  .msg {
    border-radius: 14px;
    border: 1px solid var(--border);
    box-shadow: var(--shadow);
    overflow: hidden;
    margin-bottom: 14px;
  }
  .msg-user {
    background: var(--surface-user);
    border-color: color-mix(in srgb, var(--user-accent) 22%, var(--border));
  }
  .msg-assistant {
    background: var(--surface);
  }
  .msg-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 10px 18px;
    border-bottom: 1px solid color-mix(in srgb, var(--border) 75%, transparent);
    font-size: 12.5px;
    color: var(--text-subtle);
  }
  .role-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-weight: 600;
    color: var(--text);
  }
  .role-pill .dot {
    width: 8px;
    height: 8px;
    border-radius: 999px;
  }
  .msg-user .role-pill .dot { background: var(--user-accent); }
  .msg-assistant .role-pill .dot { background: var(--accent); }
  .msg-body {
    padding: 16px 20px 18px;
  }

  /* Activity (Thinking & Tools) */
  .activity-stack {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0 0 14px;
  }
  details.card {
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--surface-muted);
    overflow: hidden;
  }
  details.card > summary {
    list-style: none;
    cursor: pointer;
    padding: 8px 13px;
    font-size: 12.5px;
    font-weight: 500;
    color: var(--text-subtle);
    display: flex;
    align-items: center;
    gap: 8px;
    user-select: none;
  }
  details.card > summary::-webkit-details-marker { display: none; }
  details.card > summary::before {
    content: "▸";
    display: inline-block;
    transition: transform .15s;
    font-size: 11px;
  }
  details.card[open] > summary::before { transform: rotate(90deg); }
  details.card > summary:hover { color: var(--text); }
  .card-tag {
    font-size: 11px;
    font-weight: 600;
    padding: 1px 6px;
    border-radius: 5px;
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--text-muted);
    flex-shrink: 0;
  }
  .card-summary-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 12px;
    opacity: 0.85;
  }
  .card-content {
    border-top: 1px solid var(--border);
    padding: 10px 14px;
    background: var(--surface);
    font-size: 13px;
    line-height: 1.6;
    max-height: 440px;
    overflow: auto;
  }
  .thinking-text {
    white-space: pre-wrap;
    color: var(--text-subtle);
    font-size: 13px;
    margin: 0;
  }
  .tool-section-label {
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--text-subtle);
    margin: 6px 0 4px;
  }
  .tool-pre {
    margin: 0 0 8px;
    padding: 9px 11px;
    background: var(--code-bg);
    border: 1px solid var(--border);
    border-radius: 7px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 12px;
    line-height: 1.5;
    white-space: pre-wrap;
    word-break: break-word;
    overflow-x: auto;
  }
  .note-block {
    padding: 8px 12px;
    border-left: 3px solid var(--accent);
    background: color-mix(in srgb, var(--accent-soft) 50%, transparent);
    border-radius: 0 8px 8px 0;
    font-size: 13.5px;
    color: var(--text-muted);
  }
  .exit-badge {
    margin-left: auto;
    font-size: 11px;
    padding: 1px 6px;
    border-radius: 5px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  }
  .exit-ok { background: rgba(16, 185, 129, 0.14); color: #059669; }
  .exit-err { background: rgba(239, 68, 68, 0.14); color: #dc2626; }

  body.hide-thinking .thinking-block { display: none !important; }
  body.hide-tools .tools-block { display: none !important; }

  /* Markdown Typography */
  .md > :first-child { margin-top: 0; }
  .md > :last-child { margin-bottom: 0; }
  .md h1, .md h2, .md h3, .md h4, .md h5, .md h6 {
    margin: 1.35em 0 0.55em;
    line-height: 1.35;
    font-weight: 650;
    scroll-margin-top: 72px;
  }
  .md h1 { font-size: 1.5em; padding-bottom: 0.25em; border-bottom: 1px solid var(--border); }
  .md h2 { font-size: 1.28em; padding-bottom: 0.2em; border-bottom: 1px solid var(--border); }
  .md h3 { font-size: 1.12em; }
  .md h4 { font-size: 1em; }
  .md p { margin: 0.72em 0; }
  .md ul, .md ol { margin: 0.65em 0; padding-left: 1.5em; }
  .md li { margin: 0.28em 0; }
  .md .task-item { display: inline-flex; align-items: flex-start; gap: 7px; }
  .md .task-item input { margin-top: 0.42em; }
  .md blockquote {
    margin: 0.9em 0;
    padding: 8px 16px;
    border-left: 3.5px solid var(--border-strong);
    background: var(--surface-muted);
    border-radius: 0 8px 8px 0;
    color: var(--text-muted);
  }
  .md hr { border: none; border-top: 1px solid var(--border); margin: 1.4em 0; }
  .md a { color: var(--accent); text-decoration: none; border-bottom: 1px solid color-mix(in srgb, var(--accent) 35%, transparent); }
  .md a:hover { border-bottom-color: var(--accent); }
  .md img { max-width: 100%; height: auto; border-radius: 10px; border: 1px solid var(--border); margin: 0.6em 0; }
  .md code {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace;
    font-size: 0.875em;
    background: var(--surface-muted);
    padding: 0.14em 0.42em;
    border-radius: 5px;
    border: 1px solid color-mix(in srgb, var(--border) 80%, transparent);
  }

  /* Code Blocks */
  .code-block, .mermaid-block {
    margin: 1em 0;
    border: 1px solid var(--border);
    border-radius: 10px;
    overflow: hidden;
    background: var(--code-bg);
  }
  .code-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 6px 12px;
    background: var(--code-header);
    border-bottom: 1px solid var(--border);
    font-size: 12px;
    color: var(--text-subtle);
  }
  .code-lang {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-weight: 600;
    text-transform: lowercase;
  }
  .copy-btn {
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-muted);
    border-radius: 6px;
    padding: 2px 8px;
    font-size: 11.5px;
    cursor: pointer;
  }
  .copy-btn:hover { color: var(--text); border-color: var(--border-strong); }
  .code-block pre, .mermaid-source {
    margin: 0;
    padding: 13px 15px;
    overflow-x: auto;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 13px;
    line-height: 1.55;
  }
  .code-block pre code, .mermaid-source code {
    background: none;
    border: none;
    padding: 0;
    font-size: inherit;
  }
  .mermaid-render svg { max-width: 100%; height: auto; display: block; margin: 12px auto; padding: 0 12px; }
  .tok-k { color: var(--tok-k); font-weight: 500; }
  .tok-s { color: var(--tok-s); }
  .tok-c { color: var(--tok-c); font-style: italic; }
  .tok-n { color: var(--tok-n); }
  .tok-f { color: var(--tok-f); }
  .tok-p { color: var(--tok-p); }

  /* Tables */
  .table-wrap { overflow-x: auto; margin: 1em 0; border: 1px solid var(--border); border-radius: 10px; }
  .md table { width: 100%; border-collapse: collapse; font-size: 14px; }
  .md th, .md td { padding: 9px 12px; border-bottom: 1px solid var(--border); }
  .md thead th { background: var(--surface-muted); font-weight: 600; }
  .md tbody tr:last-child td { border-bottom: none; }

  /* Alerts */
  .alert {
    margin: 1em 0;
    padding: 10px 14px;
    border-radius: 10px;
    border: 1px solid var(--border);
    border-left-width: 4px;
    background: var(--surface-muted);
  }
  .alert-title { font-size: 12px; font-weight: 700; letter-spacing: 0.04em; margin-bottom: 4px; }
  .alert-note { border-left-color: #3b82f6; } .alert-note .alert-title { color: #2563eb; }
  .alert-tip { border-left-color: #10b981; } .alert-tip .alert-title { color: #059669; }
  .alert-important { border-left-color: #8b5cf6; } .alert-important .alert-title { color: #7c3aed; }
  .alert-warning { border-left-color: #f59e0b; } .alert-warning .alert-title { color: #d97706; }
  .alert-caution { border-left-color: #ef4444; } .alert-caution .alert-title { color: #dc2626; }

  /* Math */
  .math-display {
    margin: 0.9em 0;
    padding: 10px 14px;
    background: var(--surface-muted);
    border-radius: 8px;
    overflow-x: auto;
    text-align: center;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 13.5px;
  }
  .math-inline {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 0.92em;
    padding: 0 2px;
  }

  /* Media Grid */
  .media-grid { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 10px; }
  .media-card { margin: 0; }
  .media-card img { max-height: 360px; max-width: 100%; border-radius: 8px; border: 1px solid var(--border); }

  /* TOC Drawer */
  .toc-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(15, 23, 42, 0.35);
    z-index: 50;
    display: none;
  }
  .toc-drawer {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    width: min(320px, 86vw);
    background: var(--surface);
    border-left: 1px solid var(--border);
    box-shadow: -8px 0 30px rgba(0, 0, 0, 0.14);
    z-index: 60;
    transform: translateX(100%);
    transition: transform .2s ease;
    display: flex;
    flex-direction: column;
  }
  body.toc-open .toc-backdrop { display: block; }
  body.toc-open .toc-drawer { transform: translateX(0); }
  .toc-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 14px 16px;
    border-bottom: 1px solid var(--border);
    font-weight: 600;
  }
  .toc-list {
    overflow-y: auto;
    padding: 10px 12px 24px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .toc-link {
    display: block;
    padding: 6px 10px;
    border-radius: 7px;
    font-size: 13px;
    color: var(--text-muted);
    text-decoration: none;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .toc-link:hover { background: var(--surface-muted); color: var(--text); }
  .toc-link.sub { padding-left: 24px; font-size: 12.5px; color: var(--text-subtle); }

  /* Footer */
  .footer {
    margin-top: 36px;
    padding-top: 16px;
    border-top: 1px solid var(--border);
    font-size: 12.5px;
    color: var(--text-subtle);
    display: flex;
    flex-wrap: wrap;
    gap: 6px 18px;
  }

  .empty-state {
    padding: 28px;
    text-align: center;
    color: var(--text-subtle);
    background: var(--surface);
    border: 1px dashed var(--border-strong);
    border-radius: 12px;
  }

  /* v1.3.0 Interactive Reader Enhancements */
  :root {
    --reader-font-size: 15.5px;
    --reader-max-width: 880px;
  }
  body { font-size: var(--reader-font-size); }
  .container { max-width: var(--reader-max-width); transition: max-width .18s ease; }
  .hero-subtitle {
    margin: 0 0 10px;
    font-size: 15px;
    color: var(--text-muted);
    line-height: 1.55;
  }
  .reading-progress {
    position: absolute;
    left: 0;
    right: 0;
    bottom: -1px;
    height: 2.5px;
    background: transparent;
    pointer-events: none;
  }
  .reading-progress-fill {
    height: 100%;
    width: 0%;
    background: linear-gradient(90deg, var(--accent), color-mix(in srgb, var(--user-accent) 75%, var(--accent)));
    transition: width .08s linear;
  }
  .search-bar {
    position: sticky;
    top: 50px;
    z-index: 35;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 20px;
    background: color-mix(in srgb, var(--surface) 95%, transparent);
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
    border-bottom: 1px solid var(--border);
  }
  .search-bar[hidden] { display: none !important; }
  .search-input {
    flex: 1;
    max-width: 420px;
    border: 1px solid var(--border-strong);
    border-radius: 8px;
    background: var(--bg);
    color: var(--text);
    padding: 5px 10px;
    font-size: 13px;
    outline: none;
  }
  .search-input:focus { border-color: var(--accent); }
  .search-count { font-size: 12px; color: var(--text-subtle); min-width: 48px; }
  mark.agy-hit {
    background: rgba(250, 204, 21, 0.42);
    color: inherit;
    border-radius: 3px;
    padding: 0 1px;
  }
  mark.agy-hit.current {
    background: #f59e0b;
    color: #0f172a;
    outline: 1.5px solid #d97706;
  }
  .reader-popover {
    position: fixed;
    top: 56px;
    right: 16px;
    z-index: 45;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 12px;
    box-shadow: var(--shadow);
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 220px;
  }
  .reader-popover[hidden] { display: none !important; }
  .reader-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-size: 12.5px;
    color: var(--text-muted);
  }
  .seg-group { display: inline-flex; gap: 4px; }
  .seg-btn {
    border: 1px solid var(--border);
    background: var(--surface-muted);
    color: var(--text-muted);
    border-radius: 6px;
    padding: 3px 8px;
    font-size: 12px;
    cursor: pointer;
  }
  .seg-btn.active {
    background: var(--accent-soft);
    border-color: color-mix(in srgb, var(--accent) 50%, transparent);
    color: var(--accent);
    font-weight: 600;
  }
  .msg-header-right {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    justify-content: flex-end;
  }
  .msg-action-btn {
    appearance: none;
    border: 1px solid transparent;
    background: transparent;
    color: var(--text-subtle);
    font-size: 11.5px;
    padding: 2px 6px;
    border-radius: 6px;
    cursor: pointer;
    transition: background .12s, color .12s, border-color .12s;
  }
  .msg-action-btn:hover {
    background: var(--surface-muted);
    color: var(--text);
    border-color: var(--border);
  }
  .msg-action-btn.bookmarked {
    color: #d97706;
    background: rgba(245, 158, 11, 0.12);
    border-color: rgba(245, 158, 11, 0.35);
    font-weight: 600;
  }
  .toc-section-title {
    padding: 8px 10px 4px;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--text-subtle);
  }
  .toc-bm-empty {
    padding: 4px 10px 8px;
    font-size: 12px;
    color: var(--text-subtle);
  }

  @media (max-width: 640px) {
    .topbar { padding: 8px 12px; flex-wrap: wrap; }
    .scope-badge { display: none; }
    .btn { padding: 4px 8px; font-size: 12px; }
    .search-bar { padding: 7px 12px; top: 46px; }
    .container { padding: 18px 12px 48px; }
    .msg-body { padding: 14px 14px 16px; }
    .hero h1 { font-size: 21px; }
  }

  @media print {
    body { background: #fff !important; color: #000 !important; }
    .topbar, .search-bar, .reader-popover, .toc-backdrop, .toc-drawer, .copy-btn, .msg-action-btn { display: none !important; }
    .container { max-width: 100%; padding: 0; }
    .msg { box-shadow: none !important; break-inside: avoid; }
    .card-content { max-height: none !important; overflow: visible !important; }
  }
</style>
</head>
<body>
<header class="topbar">
  <div class="topbar-left">
    <span class="brand-dot" aria-hidden="true"></span>
    <span class="topbar-title">${escapeHtml(title)}</span>
    <span class="scope-badge">${escapeHtml(scopeLabel)}</span>
  </div>
  <div class="topbar-actions">
    <button class="btn" type="button" id="btn-search" title="全文搜索 (Ctrl+K)">搜索</button>
    ${showToc ? `<button class="btn" type="button" id="btn-toc">目录</button>` : ''}
    <button class="btn" type="button" id="btn-reader" title="字号与宽度">排版</button>
    <button class="btn" type="button" id="btn-copy-all-md" title="复制全文 Markdown">复制 MD</button>
    ${showThinkingToggle ? `<button class="btn active" type="button" id="btn-thinking">思考</button>` : ''}
    ${showToolsToggle ? `<button class="btn active" type="button" id="btn-tools">工具</button>` : ''}
    ${needsEnhanceBtn ? `<button class="btn" type="button" id="btn-enhance">增强渲染</button>` : ''}
    <button class="btn" type="button" id="btn-print">打印</button>
    <button class="btn" type="button" id="btn-theme">主题</button>
  </div>
  <div class="reading-progress" aria-hidden="true"><div class="reading-progress-fill" id="reading-progress-fill"></div></div>
</header>

<div class="search-bar" id="search-bar" hidden>
  <input class="search-input" id="search-input" type="search" placeholder="搜索本页内容… (Enter 下一个，Esc 关闭)" />
  <span class="search-count" id="search-count"></span>
  <button class="btn" type="button" id="btn-search-prev">上一个</button>
  <button class="btn" type="button" id="btn-search-next">下一个</button>
  <button class="btn" type="button" id="btn-search-close">关闭</button>
</div>

<div class="reader-popover" id="reader-popover" hidden>
  <div class="reader-row">
    <span>字号</span>
    <div class="seg-group">
      <button class="seg-btn" type="button" id="btn-font-dec">A-</button>
      <span id="font-size-label" style="min-width:34px;text-align:center;line-height:24px;">15.5</span>
      <button class="seg-btn" type="button" id="btn-font-inc">A+</button>
    </div>
  </div>
  <div class="reader-row">
    <span>宽度</span>
    <div class="seg-group">
      <button class="seg-btn" type="button" data-width="720px">窄</button>
      <button class="seg-btn" type="button" data-width="880px">标准</button>
      <button class="seg-btn" type="button" data-width="1120px">宽</button>
    </div>
  </div>
</div>

${showToc ? `
<div class="toc-backdrop" id="toc-backdrop"></div>
<aside class="toc-drawer" aria-label="目录">
  <div class="toc-header">
    <span>目录与书签</span>
    <button class="btn" type="button" id="btn-toc-close">关闭</button>
  </div>
  <nav class="toc-list">
    <div class="toc-section-title">我的书签</div>
    <div id="toc-bookmarks"><div class="toc-bm-empty">点击消息右上角「书签」即可收藏到此处（离线保存）</div></div>
    <div class="toc-section-title">内容导航</div>
    ${tocItems.map((it) => `<a class="toc-link${it.sub ? ' sub' : ''}" href="#${escapeAttr(it.id)}">${escapeHtml(it.label)}</a>`).join('\n    ')}
  </nav>
</aside>
` : ''}

<main class="container">
  <section class="hero">
    <h1>${escapeHtml(title)}</h1>
    ${subtitle ? `<p class="hero-subtitle">${escapeHtml(subtitle)}</p>` : ''}
    <div class="hero-meta">
      <span><strong>范围：</strong>${escapeHtml(scopeLabel)}</span>
      <span><strong>导出时间：</strong>${escapeHtml(exportedAt)}</span>
      ${allModels.length ? `<span><strong>模型：</strong>${escapeHtml(allModels.join(', '))}</span>` : ''}
      ${totalTokens.input || totalTokens.output ? `<span><strong>Tokens：</strong>输入 ${totalTokens.input.toLocaleString()} / 输出 ${totalTokens.output.toLocaleString()}</span>` : ''}
    </div>
  </section>

  ${turns.length === 0 ? `<div class="empty-state">没有匹配的对话内容。</div>` : turns.map(renderTurnHtml).join('\n')}

  <footer class="footer">
    <span>Conversation ID: <code>${escapeHtml(convId)}</code></span>
    <span>由 agy-html-exporter 生成（离线自包含 HTML · v1.3.0）</span>
  </footer>
</main>

<script type="application/json" id="agy-export-payload">${rawPayloadJson}</script>

<script>
(function () {
  const root = document.documentElement;
  const body = document.body;

  // Theme toggle
  const THEME_KEY = 'agy_html_theme';
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (!root.hasAttribute('data-theme') && (saved === 'light' || saved === 'dark')) {
      root.setAttribute('data-theme', saved);
    }
  } catch {}

  const btnTheme = document.getElementById('btn-theme');
  function syncThemeLabel() {
    if (!btnTheme) return;
    const isDark = root.getAttribute('data-theme') === 'dark' ||
      (!root.hasAttribute('data-theme') && window.matchMedia('(prefers-color-scheme: dark)').matches);
    btnTheme.textContent = isDark ? '浅色' : '深色';
  }
  syncThemeLabel();
  btnTheme?.addEventListener('click', () => {
    const isDark = root.getAttribute('data-theme') === 'dark' ||
      (!root.hasAttribute('data-theme') && window.matchMedia('(prefers-color-scheme: dark)').matches);
    const next = isDark ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    try { localStorage.setItem(THEME_KEY, next); } catch {}
    syncThemeLabel();
  });

  // Print
  document.getElementById('btn-print')?.addEventListener('click', () => window.print());

  // Thinking / Tools visibility toggles
  const btnThinking = document.getElementById('btn-thinking');
  btnThinking?.addEventListener('click', () => {
    const hidden = body.classList.toggle('hide-thinking');
    btnThinking.classList.toggle('active', !hidden);
  });
  const btnTools = document.getElementById('btn-tools');
  btnTools?.addEventListener('click', () => {
    const hidden = body.classList.toggle('hide-tools');
    btnTools.classList.toggle('active', !hidden);
  });

  // TOC drawer
  const toggleToc = (open) => body.classList.toggle('toc-open', open);
  document.getElementById('btn-toc')?.addEventListener('click', () => toggleToc(!body.classList.contains('toc-open')));
  document.getElementById('btn-toc-close')?.addEventListener('click', () => toggleToc(false));
  document.getElementById('toc-backdrop')?.addEventListener('click', () => toggleToc(false));
  document.querySelectorAll('.toc-link').forEach((a) => a.addEventListener('click', () => toggleToc(false)));

  // Copy buttons (with file:// fallback)
  function copyText(text, btn) {
    const done = () => {
      const prev = btn.textContent;
      btn.textContent = '已复制';
      setTimeout(() => { btn.textContent = prev; }, 1400);
    };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
    } else {
      fallbackCopy(text, done);
    }
  }
  function fallbackCopy(text, cb) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch {}
    document.body.removeChild(ta);
    cb();
  }
  document.querySelectorAll('[data-copy-code]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const code = btn.closest('.code-block')?.querySelector('pre code')?.textContent || '';
      copyText(code, btn);
    });
  });
  document.querySelectorAll('[data-copy-mermaid]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const src = btn.closest('.mermaid-block')?.getAttribute('data-source') || '';
      copyText(src, btn);
    });
  });

  // Optional on-demand CDN enhancement for KaTeX & Mermaid
  let enhanced = false;
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }
  function loadStyle(href) {
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = href;
    document.head.appendChild(l);
  }
  window.__agyEnhance = async function (silent) {
    const btn = document.getElementById('btn-enhance');
    if (enhanced) return;
    if (btn) { btn.disabled = true; btn.textContent = '加载中…'; }
    try {
      const mathEls = document.querySelectorAll('[data-tex]');
      if (mathEls.length > 0) {
        loadStyle('https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css');
        await loadScript('https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js');
        mathEls.forEach((el) => {
          const tex = el.getAttribute('data-tex') || '';
          const display = el.classList.contains('math-display');
          try { window.katex.render(tex, el, { displayMode: display, throwOnError: false }); } catch {}
        });
      }
      const mermaidEls = document.querySelectorAll('.mermaid-block');
      if (mermaidEls.length > 0) {
        await loadScript('https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js');
        const isDark = root.getAttribute('data-theme') === 'dark' ||
          (!root.hasAttribute('data-theme') && window.matchMedia('(prefers-color-scheme: dark)').matches);
        window.mermaid.initialize({ startOnLoad: false, theme: isDark ? 'dark' : 'default' });
        let idx = 0;
        for (const block of mermaidEls) {
          const src = block.getAttribute('data-source') || '';
          const target = block.querySelector('.mermaid-render');
          if (!target) continue;
          try {
            const { svg } = await window.mermaid.render('agy-mmd-' + (++idx), src);
            target.innerHTML = svg;
          } catch {}
        }
      }
      enhanced = true;
      if (btn) { btn.textContent = '已增强'; btn.classList.add('active'); }
    } catch {
      if (btn) { btn.disabled = false; btn.textContent = '加载失败'; }
      if (!silent) alert('无法从 CDN 加载 KaTeX/Mermaid，请检查网络连接。离线源码仍可正常阅读。');
    }
  };
  document.getElementById('btn-enhance')?.addEventListener('click', () => window.__agyEnhance(false));

  // Payload for Copy Markdown / Bookmarks
  let payload = { convId: '', fullMarkdown: '', turns: {} };
  try {
    const rawEl = document.getElementById('agy-export-payload');
    if (rawEl) payload = JSON.parse(rawEl.textContent || '{}');
  } catch {}

  document.getElementById('btn-copy-all-md')?.addEventListener('click', (e) => {
    copyText(payload.fullMarkdown || '', e.currentTarget);
  });
  document.querySelectorAll('[data-copy-turn-md]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = btn.getAttribute('data-copy-turn-md');
      copyText((payload.turns && payload.turns[idx]) || '', btn);
    });
  });
  document.querySelectorAll('[data-copy-turn-text]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const bodyEl = btn.closest('.msg')?.querySelector('.msg-body');
      copyText(bodyEl ? bodyEl.innerText.trim() : '', btn);
    });
  });

  // Reading progress bar
  const progressFill = document.getElementById('reading-progress-fill');
  function updateProgress() {
    if (!progressFill) return;
    const h = document.documentElement.scrollHeight - window.innerHeight;
    const pct = h > 0 ? Math.min(100, Math.max(0, (window.scrollY / h) * 100)) : 100;
    progressFill.style.width = pct.toFixed(1) + '%';
  }
  window.addEventListener('scroll', updateProgress, { passive: true });
  window.addEventListener('resize', updateProgress, { passive: true });
  updateProgress();

  // Reader typography controls (font size + width)
  const PREFS_KEY = 'agy_reader_prefs';
  let prefs = { fontSize: 15.5, width: '880px' };
  try {
    const savedPrefs = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null');
    if (savedPrefs && typeof savedPrefs === 'object') {
      if (Number.isFinite(savedPrefs.fontSize)) prefs.fontSize = Math.min(21, Math.max(13, savedPrefs.fontSize));
      if (['720px', '880px', '1120px'].includes(savedPrefs.width)) prefs.width = savedPrefs.width;
    }
  } catch {}
  const fontLabel = document.getElementById('font-size-label');
  function applyPrefs() {
    root.style.setProperty('--reader-font-size', prefs.fontSize + 'px');
    root.style.setProperty('--reader-max-width', prefs.width);
    if (fontLabel) fontLabel.textContent = String(prefs.fontSize);
    document.querySelectorAll('[data-width]').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-width') === prefs.width);
    });
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch {}
  }
  applyPrefs();
  const readerPop = document.getElementById('reader-popover');
  document.getElementById('btn-reader')?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (readerPop) readerPop.hidden = !readerPop.hidden;
  });
  document.addEventListener('click', (e) => {
    if (readerPop && !readerPop.hidden && !readerPop.contains(e.target) && e.target.id !== 'btn-reader') {
      readerPop.hidden = true;
    }
  });
  document.getElementById('btn-font-dec')?.addEventListener('click', () => {
    prefs.fontSize = Math.max(13, Math.round((prefs.fontSize - 0.5) * 10) / 10);
    applyPrefs();
  });
  document.getElementById('btn-font-inc')?.addEventListener('click', () => {
    prefs.fontSize = Math.min(21, Math.round((prefs.fontSize + 0.5) * 10) / 10);
    applyPrefs();
  });
  document.querySelectorAll('[data-width]').forEach((b) => {
    b.addEventListener('click', () => {
      prefs.width = b.getAttribute('data-width') || '880px';
      applyPrefs();
    });
  });

  // Offline Bookmarks (localStorage)
  const BM_KEY = 'agy_bm_' + (payload.convId || 'default');
  let bookmarks = [];
  try {
    const rawBm = JSON.parse(localStorage.getItem(BM_KEY) || '[]');
    if (Array.isArray(rawBm)) bookmarks = rawBm;
  } catch {}
  function saveBookmarks() {
    try { localStorage.setItem(BM_KEY, JSON.stringify(bookmarks)); } catch {}
  }
  function renderBookmarks() {
    document.querySelectorAll('[data-bookmark-turn]').forEach((btn) => {
      const id = btn.getAttribute('data-bookmark-turn');
      const on = bookmarks.some((x) => x.id === id);
      btn.classList.toggle('bookmarked', on);
      btn.textContent = on ? '★ 已收藏' : '☆ 书签';
    });
    const host = document.getElementById('toc-bookmarks');
    if (!host) return;
    host.innerHTML = '';
    if (bookmarks.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'toc-bm-empty';
      empty.textContent = '点击消息右上角「书签」即可收藏到此处（离线保存）';
      host.appendChild(empty);
      return;
    }
    for (const bm of bookmarks) {
      const a = document.createElement('a');
      a.className = 'toc-link';
      a.href = '#turn-' + bm.id;
      a.textContent = '★ ' + bm.label;
      a.addEventListener('click', () => toggleToc(false));
      host.appendChild(a);
    }
  }
  document.querySelectorAll('[data-bookmark-turn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-bookmark-turn');
      const idx = bookmarks.findIndex((x) => x.id === id);
      if (idx >= 0) {
        bookmarks.splice(idx, 1);
      } else {
        const label = btn.getAttribute('data-bookmark-label') || ('Turn ' + id);
        bookmarks.push({ id, label });
      }
      saveBookmarks();
      renderBookmarks();
    });
  });
  renderBookmarks();

  // Full-text Search with match highlighting
  const searchBar = document.getElementById('search-bar');
  const searchInput = document.getElementById('search-input');
  const searchCount = document.getElementById('search-count');
  let hits = [];
  let hitIdx = -1;

  function clearHighlights() {
    document.querySelectorAll('mark.agy-hit').forEach((m) => {
      const parent = m.parentNode;
      if (parent) {
        parent.replaceChild(document.createTextNode(m.textContent || ''), m);
        parent.normalize();
      }
    });
    hits = [];
    hitIdx = -1;
    if (searchCount) searchCount.textContent = '';
  }

  function focusHit(nextIdx) {
    if (!hits.length) {
      if (searchCount) searchCount.textContent = searchInput?.value.trim() ? '0 / 0' : '';
      return;
    }
    if (hitIdx >= 0 && hits[hitIdx]) hits[hitIdx].classList.remove('current');
    hitIdx = (nextIdx + hits.length) % hits.length;
    const target = hits[hitIdx];
    // Expand collapsed details containing this hit
    let cur = target.parentElement;
    while (cur) {
      if (cur.tagName === 'DETAILS') cur.open = true;
      cur = cur.parentElement;
    }
    target.classList.add('current');
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (searchCount) searchCount.textContent = (hitIdx + 1) + ' / ' + hits.length;
  }

  function runSearch() {
    clearHighlights();
    const q = (searchInput?.value || '').trim();
    if (!q) return;
    const qLower = q.toLowerCase();
    const nodesToHighlight = [];
    document.querySelectorAll('.msg-body').forEach((container) => {
      const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          if (!node.nodeValue || !node.nodeValue.toLowerCase().includes(qLower)) return NodeFilter.FILTER_REJECT;
          const tag = node.parentElement?.tagName;
          if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'BUTTON') return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        },
      });
      let n;
      while ((n = walker.nextNode())) nodesToHighlight.push(n);
    });
    for (const node of nodesToHighlight) {
      const text = node.nodeValue || '';
      const lower = text.toLowerCase();
      let pos = 0;
      const frag = document.createDocumentFragment();
      while (pos < text.length) {
        const found = lower.indexOf(qLower, pos);
        if (found === -1) {
          frag.appendChild(document.createTextNode(text.slice(pos)));
          break;
        }
        if (found > pos) frag.appendChild(document.createTextNode(text.slice(pos, found)));
        const mark = document.createElement('mark');
        mark.className = 'agy-hit';
        mark.textContent = text.slice(found, found + q.length);
        frag.appendChild(mark);
        hits.push(mark);
        pos = found + q.length;
      }
      node.parentNode?.replaceChild(frag, node);
    }
    focusHit(0);
  }

  function openSearch() {
    if (!searchBar) return;
    searchBar.hidden = false;
    searchInput?.focus();
    searchInput?.select();
  }
  function closeSearch() {
    if (!searchBar) return;
    searchBar.hidden = true;
    clearHighlights();
  }
  document.getElementById('btn-search')?.addEventListener('click', () => {
    if (searchBar?.hidden) openSearch(); else closeSearch();
  });
  document.getElementById('btn-search-close')?.addEventListener('click', closeSearch);
  document.getElementById('btn-search-next')?.addEventListener('click', () => focusHit(hitIdx + 1));
  document.getElementById('btn-search-prev')?.addEventListener('click', () => focusHit(hitIdx - 1));
  let searchTimer = null;
  searchInput?.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(runSearch, 120);
  });
  searchInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      focusHit(e.shiftKey ? hitIdx - 1 : hitIdx + 1);
    } else if (e.key === 'Escape') {
      closeSearch();
    }
  });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openSearch();
    } else if (e.key === '/' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
      e.preventDefault();
      openSearch();
    } else if (e.key === 'Escape' && searchBar && !searchBar.hidden) {
      closeSearch();
    }
  });
})();
</script>
${cdnScriptBlock}
</body>
</html>
`;
}

function renderTurnHtml(turn) {
  const userSection = turn.showUser ? `
    <article class="msg msg-user">
      <div class="msg-header">
        <span class="role-pill"><span class="dot"></span>User · 第 ${turn.index} 轮</span>
        ${turn.userTime ? `<span>${escapeHtml(formatLocalTime(turn.userTime))}</span>` : ''}
      </div>
      <div class="msg-body">
        <div class="md">${turn.userHtml}</div>
        ${turn.userMediaHtml}
      </div>
    </article>` : '';

  const activityHtml = turn.activityHtml.length > 0
    ? `<div class="activity-stack">${turn.activityHtml.join('\n')}</div>`
    : '';

  const replyContent = turn.replyHtml
    ? `<div class="md">${turn.replyHtml}</div>`
    : `<p style="color:var(--text-subtle);margin:0;">（此轮暂无最终文本回复）</p>`;

  const assistantMeta = [
    turn.finalReplyModel ? escapeHtml(turn.finalReplyModel) : '',
    turn.finalReplyTime ? escapeHtml(formatLocalTime(turn.finalReplyTime)) : '',
  ].filter(Boolean).join(' · ');

  const bmLabel = escapeAttr(truncate(turn.bookmarkLabel || `Turn ${turn.index}`, 26));

  const assistantSection = `
    <article class="msg msg-assistant">
      <div class="msg-header">
        <span class="role-pill"><span class="dot"></span>Antigravity${turn.showUser ? '' : ` · 第 ${turn.index} 轮回复`}</span>
        <span class="msg-header-right">
          ${assistantMeta ? `<span>${assistantMeta}</span>` : ''}
          <button class="msg-action-btn" type="button" data-copy-turn-md="${turn.index}" title="复制本轮 Markdown">MD</button>
          <button class="msg-action-btn" type="button" data-copy-turn-text="${turn.index}" title="复制本轮纯文本">文本</button>
          <button class="msg-action-btn" type="button" data-bookmark-turn="${turn.index}" data-bookmark-label="${bmLabel}" title="离线收藏本轮">☆ 书签</button>
        </span>
      </div>
      <div class="msg-body">
        ${activityHtml}
        ${replyContent}
      </div>
    </article>`;

  return `
  <section class="turn" id="turn-${turn.index}">
    ${turn.showDivider ? `<div class="turn-divider">Turn ${turn.index}</div>` : ''}
    ${userSection}
    ${assistantSection}
  </section>`;
}

// ---------------------------------------------------------------------------
// Open in Default Browser
// ---------------------------------------------------------------------------

function openInBrowser(filePath) {
  try {
    if (process.platform === 'win32') {
      spawn('cmd.exe', ['/c', 'start', '', filePath], { detached: true, stdio: 'ignore' }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [filePath], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [filePath], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch (err) {
    console.warn(`Warning: Failed to auto-open file: ${err.message}`);
  }
}

function openFolder(targetPath) {
  const dir = fs.existsSync(targetPath) && fs.statSync(targetPath).isDirectory()
    ? targetPath
    : path.dirname(targetPath);
  try {
    if (process.platform === 'win32') {
      if (fs.existsSync(targetPath) && fs.statSync(targetPath).isFile()) {
        spawn('explorer.exe', ['/select,', targetPath], { detached: true, stdio: 'ignore' }).unref();
      } else {
        spawn('explorer.exe', [dir], { detached: true, stdio: 'ignore' }).unref();
      }
    } else if (process.platform === 'darwin') {
      spawn('open', [fs.existsSync(targetPath) ? '-R' : '', fs.existsSync(targetPath) ? targetPath : dir].filter(Boolean), { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [dir], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch (err) {
    console.warn(`Warning: Failed to open folder: ${err.message}`);
  }
}

function safeJsonForScript(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function buildMarkdownExport({ title, subtitle, convId, scopeLabel, exportedAt, allModels, totalTokens, selectedTurns, opts }) {
  const lines = [];
  lines.push('---');
  lines.push(`title: ${JSON.stringify(title)}`);
  if (subtitle) lines.push(`subtitle: ${JSON.stringify(subtitle)}`);
  lines.push(`conversation_id: ${JSON.stringify(convId)}`);
  lines.push(`scope: ${JSON.stringify(scopeLabel)}`);
  lines.push(`exported_at: ${JSON.stringify(exportedAt)}`);
  if (allModels.length) lines.push(`models: ${JSON.stringify(allModels)}`);
  if (totalTokens.input || totalTokens.output) {
    lines.push(`tokens: { input: ${totalTokens.input}, output: ${totalTokens.output} }`);
  }
  lines.push('---', '');
  lines.push(`# ${title}`);
  if (subtitle) lines.push('', `> ${subtitle}`);
  lines.push('');

  for (const t of selectedTurns) {
    if (selectedTurns.length > 1) {
      lines.push(`## Turn ${t.index}`, '');
    }
    if (!opts.replyOnly && t.userText) {
      lines.push('### User', '', t.userText, '');
    }
    if (!opts.replyOnly) {
      if (opts.includeThinking) {
        for (const act of t.activity) {
          if (act.kind === 'thinking') {
            lines.push('<details>', '<summary>Thinking</summary>', '', '```text', act.text, '```', '</details>', '');
          }
        }
      }
      if (opts.includeTools) {
        for (const act of t.activity) {
          if (act.kind === 'tool') {
            lines.push('<details>', `<summary>Tool: ${act.name}</summary>`, '');
            if (act.formattedArgs && act.formattedArgs !== '{}') {
              lines.push('```json', act.formattedArgs, '```', '');
            }
            if (act.output !== null) {
              const capped = act.output.length > MAX_TOOL_OUTPUT_CHARS
                ? act.output.slice(0, MAX_TOOL_OUTPUT_CHARS) + '\n…(truncated)'
                : act.output;
              lines.push('```text', capped, '```', '');
            }
            lines.push('</details>', '');
          }
        }
      }
    }
    if (!opts.replyOnly) lines.push('### Antigravity', '');
    lines.push(t.finalReply || '（此轮暂无最终文本回复）', '');
  }
  return lines.join('\n').trimEnd() + '\n';
}

function buildJsonExport({ title, subtitle, convId, scopeLabel, exportedAt, allModels, totalTokens, selectedTurns, opts }) {
  return JSON.stringify({
    schemaVersion: '1.3',
    title,
    subtitle: subtitle || undefined,
    conversationId: convId,
    scope: scopeLabel,
    exportedAt,
    models: allModels,
    tokens: totalTokens,
    options: {
      replyOnly: opts.replyOnly,
      includeThinking: opts.includeThinking,
      includeTools: opts.includeTools,
    },
    turns: selectedTurns.map((t) => ({
      index: t.index,
      user: opts.replyOnly ? undefined : { text: t.userText, time: t.userTime || undefined },
      reply: {
        text: t.finalReply,
        model: t.finalReplyModel || undefined,
        time: t.finalReplyTime || undefined,
      },
      thinking: (!opts.replyOnly && opts.includeThinking)
        ? t.activity.filter((a) => a.kind === 'thinking').map((a) => ({ text: a.text, model: a.model || undefined, time: a.created_at || undefined }))
        : undefined,
      tools: (!opts.replyOnly && opts.includeTools)
        ? t.activity.filter((a) => a.kind === 'tool').map((a) => ({
          name: a.name,
          summary: a.summary,
          args: a.args,
          exitCode: a.exitCode,
          output: a.output !== null && a.output.length > MAX_TOOL_OUTPUT_CHARS ? a.output.slice(0, MAX_TOOL_OUTPUT_CHARS) : a.output,
          error: a.error || undefined,
        }))
        : undefined,
    })),
  }, null, 2);
}

function buildArchiveIndexHtml({ title, subtitle, exportedAt, items, theme = 'auto' }) {
  const initialThemeAttr = theme === 'auto' ? '' : ` data-theme="${theme}"`;
  const totalTurns = items.reduce((acc, x) => acc + (x.turnsExported || 0), 0);
  const totalBytes = items.reduce((acc, x) => acc + (x.totalBytes || 0), 0);
  const payload = safeJsonForScript(items);

  return `<!DOCTYPE html>
<html lang="zh-CN"${initialThemeAttr}>
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(title)}</title>
<style>
  :root {
    --bg: #f8fafc; --surface: #ffffff; --muted: #f1f5f9;
    --border: #e2e8f0; --text: #0f172a; --sub: #64748b;
    --accent: #0284c7; --accent-soft: #e0f2fe;
  }
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) {
      --bg: #0b1120; --surface: #111827; --muted: #1e293b;
      --border: #1e293b; --text: #e2e8f0; --sub: #94a3b8;
      --accent: #38bdf8; --accent-soft: rgba(56, 189, 248, 0.14);
    }
  }
  :root[data-theme="dark"] {
    --bg: #0b1120; --surface: #111827; --muted: #1e293b;
    --border: #1e293b; --text: #e2e8f0; --sub: #94a3b8;
    --accent: #38bdf8; --accent-soft: rgba(56, 189, 248, 0.14);
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; background: var(--bg); color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", Roboto, sans-serif;
    line-height: 1.55;
  }
  .wrap { max-width: 980px; margin: 0 auto; padding: 32px 20px 64px; }
  .head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 18px; }
  h1 { margin: 0 0 6px; font-size: 28px; }
  .sub { margin: 0; color: var(--sub); font-size: 14px; }
  .stats { display: flex; flex-wrap: wrap; gap: 8px 18px; margin-top: 10px; font-size: 13px; color: var(--sub); }
  .stats strong { color: var(--text); }
  .controls {
    display: flex; flex-wrap: wrap; align-items: center; gap: 10px;
    padding: 12px; background: var(--surface); border: 1px solid var(--border);
    border-radius: 12px; margin-bottom: 18px;
  }
  .controls input {
    flex: 1; min-width: 200px; border: 1px solid var(--border); border-radius: 8px;
    background: var(--bg); color: var(--text); padding: 7px 11px; font-size: 14px; outline: none;
  }
  .controls input:focus { border-color: var(--accent); }
  .controls select, .btn {
    border: 1px solid var(--border); border-radius: 8px; background: var(--muted);
    color: var(--text); padding: 6px 11px; font-size: 13px; cursor: pointer;
  }
  .chip {
    border: 1px solid var(--border); border-radius: 999px; background: var(--bg);
    color: var(--sub); padding: 5px 11px; font-size: 12.5px; cursor: pointer;
  }
  .chip.active { background: var(--accent-soft); color: var(--accent); border-color: color-mix(in srgb, var(--accent) 45%, transparent); font-weight: 600; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(290px, 1fr)); gap: 14px; }
  .card {
    background: var(--surface); border: 1px solid var(--border); border-radius: 12px;
    padding: 15px 16px; display: flex; flex-direction: column; gap: 8px;
    transition: border-color .15s, transform .12s;
  }
  .card:hover { border-color: var(--accent); transform: translateY(-1px); }
  .card-title { font-weight: 650; font-size: 15.5px; line-height: 1.35; }
  .card-snippet {
    font-size: 13px; color: var(--sub);
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
  }
  .card-meta { font-size: 12px; color: var(--sub); display: flex; flex-wrap: wrap; gap: 6px 10px; margin-top: auto; }
  .links { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
  .link-pill {
    text-decoration: none; font-size: 12px; font-weight: 600; padding: 3px 9px;
    border-radius: 7px; border: 1px solid var(--border); background: var(--muted); color: var(--text);
  }
  .link-pill.html { background: var(--accent-soft); color: var(--accent); border-color: color-mix(in srgb, var(--accent) 40%, transparent); }
  .empty { text-align: center; padding: 36px; color: var(--sub); border: 1px dashed var(--border); border-radius: 12px; }
</style>
</head>
<body>
<div class="wrap">
  <div class="head">
    <div>
      <h1>${escapeHtml(title)}</h1>
      ${subtitle ? `<p class="sub">${escapeHtml(subtitle)}</p>` : ''}
      <div class="stats">
        <span><strong>${items.length}</strong> 条对话</span>
        <span><strong>${totalTurns}</strong> 轮内容</span>
        <span>总大小 <strong>${escapeHtml(formatBytes(totalBytes))}</strong></span>
        <span>归档时间：${escapeHtml(exportedAt)}</span>
      </div>
    </div>
    <button class="btn" type="button" id="btn-theme">主题</button>
  </div>
  <div class="controls">
    <input type="search" id="q" placeholder="搜索对话标题、摘要或 ID…" />
    <button class="chip active" type="button" data-fmt="all">全部</button>
    <button class="chip" type="button" data-fmt="html">HTML</button>
    <button class="chip" type="button" data-fmt="md">MD</button>
    <button class="chip" type="button" data-fmt="json">JSON</button>
    <select id="sort">
      <option value="time">最新更新</option>
      <option value="turns">轮次最多</option>
      <option value="title">标题 A–Z</option>
    </select>
  </div>
  <div id="grid" class="grid"></div>
</div>
<script type="application/json" id="archive-data">${payload}</script>
<script>
(function () {
  const root = document.documentElement;
  document.getElementById('btn-theme')?.addEventListener('click', () => {
    const isDark = root.getAttribute('data-theme') === 'dark' ||
      (!root.hasAttribute('data-theme') && window.matchMedia('(prefers-color-scheme: dark)').matches);
    root.setAttribute('data-theme', isDark ? 'light' : 'dark');
  });
  const items = JSON.parse(document.getElementById('archive-data').textContent || '[]');
  const qEl = document.getElementById('q');
  const sortEl = document.getElementById('sort');
  const grid = document.getElementById('grid');
  let fmt = 'all';

  function render() {
    const q = (qEl.value || '').trim().toLowerCase();
    let list = items.filter((it) => {
      if (fmt !== 'all' && !it.files.some((f) => f.format === fmt)) return false;
      if (!q) return true;
      return (it.title || '').toLowerCase().includes(q) ||
        (it.snippet || '').toLowerCase().includes(q) ||
        (it.conversationId || '').toLowerCase().includes(q);
    });
    const mode = sortEl.value;
    if (mode === 'turns') list.sort((a, b) => (b.turnsExported || 0) - (a.turnsExported || 0));
    else if (mode === 'title') list.sort((a, b) => String(a.title).localeCompare(String(b.title)));
    else list.sort((a, b) => (b.sortTime || 0) - (a.sortTime || 0));

    grid.innerHTML = '';
    if (!list.length) {
      grid.className = 'empty';
      grid.textContent = '没有匹配的归档对话。';
      return;
    }
    grid.className = 'grid';
    for (const it of list) {
      const card = document.createElement('article');
      card.className = 'card';
      const t = document.createElement('div');
      t.className = 'card-title';
      t.textContent = it.title;
      const s = document.createElement('div');
      s.className = 'card-snippet';
      s.textContent = it.snippet || '';
      const m = document.createElement('div');
      m.className = 'card-meta';
      m.textContent = [it.scope, it.updatedLabel, it.sizeFormatted].filter(Boolean).join(' · ');
      const links = document.createElement('div');
      links.className = 'links';
      for (const f of it.files) {
        const a = document.createElement('a');
        a.className = 'link-pill ' + f.format;
        a.href = './' + f.filename;
        a.textContent = f.format.toUpperCase();
        links.appendChild(a);
      }
      card.append(t, s, m, links);
      grid.appendChild(card);
    }
  }

  document.querySelectorAll('[data-fmt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      fmt = btn.getAttribute('data-fmt') || 'all';
      document.querySelectorAll('[data-fmt]').forEach((b) => b.classList.toggle('active', b === btn));
      render();
    });
  });
  qEl.addEventListener('input', render);
  sortEl.addEventListener('change', render);
  render();
})();
</script>
</body>
</html>`;
}

// ---------------------------------------------------------------------------
// Reusable Export API (used by both CLI and sidecar UI)
// ---------------------------------------------------------------------------

async function exportConversation(rawOpts = {}) {
  const opts = {
    conv: '',
    latest: false,
    search: '',
    mode: '',
    lastReply: false,
    replyOnly: true,
    turn: null,
    from: null,
    to: null,
    turnIndices: null, // Optional array of 1-indexed turn numbers (for UI multi-select)
    includeThinking: false,
    includeTools: false,
    expandThinking: false,
    expandTools: false,
    embedImages: true,
    cdn: false,
    theme: 'auto',
    format: 'html', // html | md | json
    title: '',
    subtitle: '',
    out: '',
    outDir: '',
    open: false,
    ...rawOpts,
  };
  const fmt = opts.format === 'markdown' ? 'md' : String(opts.format || 'html').toLowerCase();
  if (!['html', 'md', 'json'].includes(fmt)) {
    throw new Error(`Invalid format: ${opts.format} (expected html|md|json)`);
  }
  opts.format = fmt;

  let convId = opts.conv || '';
  let apiMeta = null;

  if (!convId && opts.search) {
    const convs = await listLocalConversations(100);
    const q = opts.search.toLowerCase();
    const hit = convs.find((c) => c.title.toLowerCase().includes(q) || c.id.toLowerCase().startsWith(q));
    if (!hit) {
      throw new Error(`No conversation found matching "${opts.search}". Run with --list to see available IDs.`);
    }
    convId = hit.id;
    apiMeta = hit.meta;
  } else if (!convId && opts.latest) {
    const convs = await listLocalConversations(1);
    if (convs.length === 0) throw new Error('No local conversations found.');
    convId = convs[0].id;
    apiMeta = convs[0].meta;
  } else if (!convId) {
    convId = process.env.ANTIGRAVITY_CONVERSATION_ID || '';
  }

  if (!convId) {
    throw new Error('No conversation ID provided. Pass --conv <id>, --latest, --search <query>, or run inside Antigravity.');
  }
  if (!/^[A-Za-z0-9_-]+$/.test(convId)) {
    throw new Error(`Invalid conversation ID: ${convId}`);
  }

  const transcriptPath = getTranscriptPath(convId);
  if (!transcriptPath) {
    throw new Error(`Transcript not found for conversation ID: ${convId}`);
  }

  if (!apiMeta) {
    const metaRes = await callConversationService('GetConversation', { conversationId: convId });
    apiMeta = metaRes || null;
  }

  const allTurns = parseTranscript(transcriptPath);
  if (allTurns.length === 0) {
    throw new Error(`Conversation ${convId} has no parsed user turns.`);
  }

  const hasCustomIndices = Array.isArray(opts.turnIndices) && opts.turnIndices.length > 0;
  let mode = opts.mode;
  if (!mode) {
    if (hasCustomIndices) mode = 'selected';
    else if (opts.from !== null || opts.to !== null) mode = 'range';
    else if (opts.turn !== null && opts.replyOnly) mode = 'reply';
    else if (opts.turn !== null) mode = 'range';
    else mode = 'full';
  }

  let selectedTurns = [];
  let scopeLabel = '';
  let fileSuffix = '';

  if (hasCustomIndices && mode !== 'reply') {
    const wanted = new Set(opts.turnIndices.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 1));
    selectedTurns = allTurns.filter((t) => wanted.has(t.index));
    if (selectedTurns.length === 0) {
      throw new Error('No matching turns selected.');
    }
    const idxs = selectedTurns.map((t) => t.index);
    if (idxs.length === allTurns.length) {
      scopeLabel = opts.replyOnly ? `仅回复 · ${selectedTurns.length} 轮` : `完整对话 · ${selectedTurns.length} 轮`;
    } else if (idxs.length === 1) {
      scopeLabel = opts.replyOnly ? `第 ${idxs[0]} 轮回复` : `第 ${idxs[0]} 轮`;
      fileSuffix = opts.replyOnly ? `-turn${idxs[0]}-reply` : `-turn${idxs[0]}`;
    } else {
      scopeLabel = opts.replyOnly
        ? `已选 ${idxs.length} 轮回复（#${idxs.join(', #')}）`
        : `已选 ${idxs.length} 轮（#${idxs.join(', #')}）`;
      fileSuffix = opts.replyOnly
        ? `-turns-${idxs[0]}-${idxs[idxs.length - 1]}-replies`
        : `-turns-${idxs[0]}-${idxs[idxs.length - 1]}`;
    }
  } else if (mode === 'reply') {
    let targetTurn = null;
    if (opts.turn !== null) {
      targetTurn = allTurns.find((t) => t.index === opts.turn);
      if (!targetTurn) throw new Error(`Turn ${opts.turn} not found (conversation has ${allTurns.length} turns).`);
    } else {
      for (let k = allTurns.length - 1; k >= 0; k--) {
        if (allTurns[k].finalReply) {
          targetTurn = allTurns[k];
          break;
        }
      }
      if (!targetTurn) targetTurn = allTurns[allTurns.length - 1];
    }
    selectedTurns = [targetTurn];
    scopeLabel = `第 ${targetTurn.index} 轮回复`;
    fileSuffix = `-turn${targetTurn.index}-reply`;
  } else if (mode === 'range') {
    const from = opts.turn !== null ? opts.turn : (opts.from ?? 1);
    const to = opts.turn !== null ? opts.turn : (opts.to ?? allTurns.length);
    if (from > to) throw new Error(`Invalid range: --from (${from}) > --to (${to})`);
    selectedTurns = allTurns.filter((t) => t.index >= from && t.index <= to);
    if (selectedTurns.length === 0) {
      throw new Error(`No turns in range ${from}..${to} (conversation has ${allTurns.length} turns).`);
    }
    scopeLabel = opts.replyOnly
      ? (from === to ? `第 ${from} 轮回复` : `第 ${from}–${to} 轮回复（共 ${selectedTurns.length} 轮）`)
      : (from === to ? `第 ${from} 轮` : `第 ${from}–${to} 轮（共 ${selectedTurns.length} 轮）`);
    fileSuffix = opts.replyOnly
      ? `-turns${selectedTurns[0].index}-${selectedTurns[selectedTurns.length - 1].index}-replies`
      : `-turns${selectedTurns[0].index}-${selectedTurns[selectedTurns.length - 1].index}`;
  } else {
    selectedTurns = allTurns;
    scopeLabel = opts.replyOnly ? `仅回复 · ${selectedTurns.length} 轮` : `完整对话 · ${selectedTurns.length} 轮`;
  }

  const apiTitle = apiMeta?.annotations?.title || apiMeta?.state?.summary || '';
  const fallbackTitle = truncate(allTurns[0].userText.replace(/\s+/g, ' ').trim(), 48) || `Conversation ${convId.slice(0, 8)}`;
  const docTitle = opts.title || apiTitle || fallbackTitle;

  const imageEmbedder = createImageEmbedder(opts.embedImages);
  const tocItems = [];
  const allModels = new Set();
  const totalTokens = { input: 0, output: 0 };
  let totalThinkingCount = 0;
  let totalToolCount = 0;
  let hasMath = false;
  let hasMermaid = false;

  const renderedTurns = selectedTurns.map((t) => {
    const ctx = {
      turnIndex: t.index,
      headings: [],
      hasMath: false,
      hasMermaid: false,
      imageEmbedder,
    };

    const showUser = !opts.replyOnly;
    const userHtml = showUser ? renderMarkdown(t.userText, ctx) : '';
    const userMediaHtml = showUser ? renderMediaList(t.userMedia, imageEmbedder) : '';

    const replyCtx = {
      turnIndex: t.index,
      headings: [],
      hasMath: false,
      hasMermaid: false,
      imageEmbedder,
    };

    const activityHtml = [];
    if (!opts.replyOnly || opts.expandThinking || opts.expandTools) {
      for (const act of t.activity) {
        if (act.kind === 'thinking' && opts.includeThinking && !opts.replyOnly) {
          totalThinkingCount++;
          activityHtml.push(
            `<details class="card thinking-block"${opts.expandThinking ? ' open' : ''}>` +
              `<summary><span class="card-tag">思考</span><span>Thinking</span>` +
              `${act.model ? `<span class="card-summary-text">${escapeHtml(act.model)}</span>` : ''}</summary>` +
              `<div class="card-content"><pre class="thinking-text">${escapeHtml(act.text)}</pre></div>` +
            `</details>`
          );
        } else if (act.kind === 'tool' && opts.includeTools && !opts.replyOnly) {
          totalToolCount++;
          let outputDisplay = '';
          if (act.output !== null) {
            const rawOut = act.output;
            const capped = rawOut.length > MAX_TOOL_OUTPUT_CHARS
              ? rawOut.slice(0, MAX_TOOL_OUTPUT_CHARS) + `\n\n…（已截断，共 ${rawOut.length.toLocaleString()} 字符）`
              : rawOut;
            outputDisplay = `<div class="tool-section-label">Output</div><pre class="tool-pre">${escapeHtml(capped)}</pre>`;
          }
          if (act.error) {
            outputDisplay += `<div class="tool-section-label">Error</div><pre class="tool-pre">${escapeHtml(act.error)}</pre>`;
          }
          const exitHtml = act.exitCode !== null
            ? `<span class="exit-badge ${act.exitCode === 0 ? 'exit-ok' : 'exit-err'}">exit ${act.exitCode}</span>`
            : '';
          const argsDisplay = act.formattedArgs && act.formattedArgs !== '{}'
            ? `<div class="tool-section-label">Arguments</div><pre class="tool-pre">${escapeHtml(act.formattedArgs)}</pre>`
            : '';
          const toolMediaHtml = renderMediaList(act.media, imageEmbedder);
          activityHtml.push(
            `<details class="card tools-block"${opts.expandTools ? ' open' : ''}>` +
              `<summary><span class="card-tag">${escapeHtml(act.name)}</span>` +
              `<span class="card-summary-text">${escapeHtml(act.summary || '')}</span>${exitHtml}</summary>` +
              `<div class="card-content">${argsDisplay}${outputDisplay}${toolMediaHtml}</div>` +
            `</details>`
          );
        } else if (act.kind === 'note' && !opts.replyOnly && opts.includeTools) {
          totalToolCount++;
          activityHtml.push(`<div class="note-block tools-block md">${renderMarkdown(act.text, replyCtx)}</div>`);
        } else if (act.kind === 'system' && opts.includeTools && !opts.replyOnly) {
          totalToolCount++;
          activityHtml.push(
            `<details class="card tools-block">` +
              `<summary><span class="card-tag">${escapeHtml(act.label)}</span>` +
              `<span class="card-summary-text">${escapeHtml(truncate(act.text.replace(/\s+/g, ' '), 80))}</span></summary>` +
              `<div class="card-content"><pre class="tool-pre">${escapeHtml(act.text.slice(0, MAX_TOOL_OUTPUT_CHARS))}</pre></div>` +
            `</details>`
          );
        }
      }
    }

    const replyHtml = t.finalReply ? renderMarkdown(t.finalReply, replyCtx) : '';

    if (ctx.hasMath || replyCtx.hasMath) hasMath = true;
    if (ctx.hasMermaid || replyCtx.hasMermaid) hasMermaid = true;
    t.models.forEach((m) => allModels.add(m));
    totalTokens.input += t.inputTokens;
    totalTokens.output += t.outputTokens;

    tocItems.push({
      id: `turn-${t.index}`,
      label: `Turn ${t.index}: ${truncate(t.userText.replace(/\s+/g, ' '), 32) || '(reply)'}`,
      sub: false,
    });
    for (const h of replyCtx.headings) {
      if (h.level <= 2) {
        tocItems.push({ id: h.id, label: h.text, sub: true });
      }
    }

    return {
      index: t.index,
      showUser,
      showDivider: selectedTurns.length > 1,
      userTime: t.userTime,
      userHtml,
      userMediaHtml,
      activityHtml,
      finalReplyModel: t.finalReplyModel,
      finalReplyTime: t.finalReplyTime,
      replyHtml,
      bookmarkLabel: truncate((t.userText || t.finalReply || `Turn ${t.index}`).replace(/\s+/g, ' ').trim(), 28),
    };
  });

  const exportedAt = formatLocalTime(new Date().toISOString());
  const modelsArr = Array.from(allModels);
  const fullMarkdown = buildMarkdownExport({
    title: docTitle,
    subtitle: opts.subtitle,
    convId,
    scopeLabel,
    exportedAt,
    allModels: modelsArr,
    totalTokens,
    selectedTurns,
    opts,
  });
  const turnMarkdownMap = {};
  for (const t of selectedTurns) {
    turnMarkdownMap[String(t.index)] = t.finalReply || '';
  }

  let content = '';
  let ext = '.html';
  if (opts.format === 'md') {
    content = fullMarkdown;
    ext = '.md';
  } else if (opts.format === 'json') {
    content = buildJsonExport({
      title: docTitle,
      subtitle: opts.subtitle,
      convId,
      scopeLabel,
      exportedAt,
      allModels: modelsArr,
      totalTokens,
      selectedTurns,
      opts,
    });
    ext = '.json';
  } else {
    content = buildHtml({
      title: docTitle,
      subtitle: opts.subtitle,
      convId,
      scopeLabel,
      turns: renderedTurns,
      opts,
      exportedAt,
      allModels: modelsArr,
      totalTokens,
      totalThinkingCount,
      totalToolCount,
      hasMath,
      hasMermaid,
      tocItems,
      fullMarkdown,
      turnMarkdownMap,
    });
    ext = '.html';
  }

  let outPath = opts.out;
  if (!outPath) {
    const dir = opts.outDir || DEFAULT_OUT_DIR;
    fs.mkdirSync(dir, { recursive: true });
    const filename = `${timestampForFile()}-${slugify(docTitle)}${fileSuffix}${ext}`;
    outPath = path.join(dir, filename);
  } else {
    fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
    outPath = path.resolve(outPath);
  }

  fs.writeFileSync(outPath, content, 'utf8');
  const sizeBytes = fs.statSync(outPath).size;
  const firstSnippet = truncate(
    (selectedTurns[0].finalReply || selectedTurns[0].userText || '').replace(/[#*`>$\\]/g, '').replace(/\s+/g, ' ').trim(),
    110
  );
  const lastTurnTime = selectedTurns[selectedTurns.length - 1].finalReplyTime || selectedTurns[selectedTurns.length - 1].userTime || '';

  const result = {
    ok: true,
    format: opts.format,
    output: outPath,
    filename: path.basename(outPath),
    fileUrl: 'file:///' + outPath.replace(/\\/g, '/'),
    title: docTitle,
    subtitle: opts.subtitle || '',
    conversationId: convId,
    mode,
    scope: scopeLabel,
    turnsExported: selectedTurns.length,
    thinkingBlocks: totalThinkingCount,
    toolBlocks: totalToolCount,
    imagesEmbedded: imageEmbedder.stats.embedded,
    imagesSkipped: imageEmbedder.stats.skipped,
    hasMath,
    hasMermaid,
    snippet: firstSnippet,
    updatedLabel: formatLocalTime(lastTurnTime),
    sortTime: Date.parse(lastTurnTime) || Date.now(),
    sizeBytes,
    sizeFormatted: formatBytes(sizeBytes),
  };

  if (opts.open) {
    openInBrowser(outPath);
  }

  return result;
}

async function exportBatchConversations({
  convIds = [],
  formats = ['html'],
  generateIndex = true,
  indexTitle = 'Antigravity 对话归档',
  indexSubtitle = '',
  outDir = '',
  open = false,
  ...commonOpts
} = {}) {
  const uniqueIds = Array.from(new Set(convIds.filter((id) => typeof id === 'string' && /^[A-Za-z0-9_-]+$/.test(id))));
  if (uniqueIds.length === 0) {
    throw new Error('No valid conversation IDs provided for batch export.');
  }
  const cleanFormats = Array.from(new Set(
    (Array.isArray(formats) && formats.length ? formats : ['html'])
      .map((f) => (f === 'markdown' ? 'md' : String(f).toLowerCase()))
      .filter((f) => ['html', 'md', 'json'].includes(f))
  ));
  if (cleanFormats.length === 0) {
    throw new Error('At least one valid format (html|md|json) is required.');
  }

  const targetDir = outDir || DEFAULT_OUT_DIR;
  fs.mkdirSync(targetDir, { recursive: true });

  const items = [];
  const allOutputs = [];
  const errors = [];

  for (const id of uniqueIds) {
    const files = [];
    let metaItem = null;
    for (const fmt of cleanFormats) {
      try {
        const res = await exportConversation({
          ...commonOpts,
          conv: id,
          format: fmt,
          outDir: targetDir,
          open: false,
        });
        files.push({
          format: fmt,
          filename: res.filename,
          output: res.output,
          sizeBytes: res.sizeBytes,
        });
        allOutputs.push(res.output);
        if (!metaItem) metaItem = res;
      } catch (err) {
        errors.push({ conversationId: id, format: fmt, error: err.message });
      }
    }
    if (metaItem && files.length > 0) {
      const totalBytes = files.reduce((a, f) => a + f.sizeBytes, 0);
      items.push({
        conversationId: id,
        title: metaItem.title,
        scope: metaItem.scope,
        turnsExported: metaItem.turnsExported,
        snippet: metaItem.snippet,
        updatedLabel: metaItem.updatedLabel,
        sortTime: metaItem.sortTime,
        totalBytes,
        sizeFormatted: formatBytes(totalBytes),
        files,
      });
    }
  }

  let indexPath = '';
  if (generateIndex && items.length > 0) {
    const indexHtml = buildArchiveIndexHtml({
      title: indexTitle,
      subtitle: indexSubtitle || `共归档 ${items.length} 条对话 · 格式：${cleanFormats.map((f) => f.toUpperCase()).join(' / ')}`,
      exportedAt: formatLocalTime(new Date().toISOString()),
      items,
      theme: commonOpts.theme || 'auto',
    });
    indexPath = path.join(targetDir, 'index.html');
    fs.writeFileSync(indexPath, indexHtml, 'utf8');
    allOutputs.push(indexPath);
  }

  if (open && indexPath) {
    openInBrowser(indexPath);
  } else if (open && allOutputs[0]) {
    openInBrowser(allOutputs[0]);
  }

  return {
    ok: items.length > 0,
    outDir: targetDir,
    indexPath,
    indexUrl: indexPath ? 'file:///' + indexPath.replace(/\\/g, '/') : '',
    exportedCount: items.length,
    fileCount: allOutputs.length,
    formats: cleanFormats,
    outputs: allOutputs,
    errors,
  };
}

export {
  BRAIN_DIR,
  DEFAULT_OUT_DIR,
  getTranscriptPath,
  listLocalConversations,
  parseTranscript,
  exportConversation,
  exportBatchConversations,
  openInBrowser,
  openFolder,
  truncate,
  formatLocalTime,
  formatBytes,
};

// ---------------------------------------------------------------------------
// CLI Entrypoint
// ---------------------------------------------------------------------------

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  if (opts.list) {
    const convs = await listLocalConversations(25);
    if (convs.length === 0) {
      console.log('No local conversations found.');
      return;
    }
    for (const c of convs) {
      console.log(`${c.id}  |  ${formatLocalTime(c.updateTime)}  |  ${formatBytes(c.sizeBytes).padStart(8)}  |  ${c.title}`);
    }
    return;
  }

  if (opts.batch) {
    const ids = opts.batch.split(',').map((s) => s.trim()).filter(Boolean);
    const res = await exportBatchConversations({
      convIds: ids,
      formats: [opts.format],
      generateIndex: opts.batchIndex,
      indexTitle: opts.title || 'Antigravity 对话归档',
      indexSubtitle: opts.subtitle || '',
      outDir: opts.outDir || DEFAULT_OUT_DIR,
      replyOnly: opts.replyOnly,
      includeThinking: opts.includeThinking,
      includeTools: opts.includeTools,
      expandThinking: opts.expandThinking,
      expandTools: opts.expandTools,
      embedImages: opts.embedImages,
      cdn: opts.cdn,
      theme: opts.theme,
      open: opts.open,
    });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  const result = await exportConversation(opts);
  console.log(JSON.stringify(result, null, 2));
}

const isDirectRun = (() => {
  if (!process.argv[1]) return false;
  try {
    const norm = (p) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
    return norm(fileURLToPath(import.meta.url)) === norm(process.argv[1]);
  } catch {
    return false;
  }
})();

if (isDirectRun) {
  main().catch((err) => {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  });
}
