/**
 * Zero-dependency smoke tests for agy-html-exporter.
 * Uses synthetic transcript data inside a temporary HOME directory so CI
 * and local runs never touch real conversations.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-html-exporter-test-'));
const convId = 'test-conv-001';
const logsDir = path.join(tmpHome, '.gemini', 'antigravity', 'brain', convId, '.system_generated', 'logs');
const outDir = path.join(tmpHome, 'out');
fs.mkdirSync(logsDir, { recursive: true });
fs.mkdirSync(outDir, { recursive: true });

// Synthetic transcript with Markdown, math, currency, Mermaid, code, table, alert, and XSS payload
const steps = [
  {
    step_index: 0,
    source: 'USER_EXPLICIT',
    type: 'USER_INPUT',
    created_at: '2026-01-01T10:00:00Z',
    content: '<USER_REQUEST>\nShow me math, code, and a table. Price is $100 and \\$50.\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nsecret meta\n</ADDITIONAL_METADATA>',
  },
  {
    step_index: 1,
    source: 'MODEL',
    type: 'PLANNER_RESPONSE',
    created_at: '2026-01-01T10:00:02Z',
    model: 'test-model',
    input_tokens: 100,
    output_tokens: 20,
    thinking: 'Thinking about how to reply safely.',
    tool_calls: [{ name: 'run_command', args: { CommandLine: '"echo hi"' } }],
  },
  {
    step_index: 2,
    source: 'MODEL',
    type: 'GENERIC',
    created_at: '2026-01-01T10:00:03Z',
    exit_code: 0,
    content: 'Created At: 2026-01-01\nCompleted At: 2026-01-01\nhi',
  },
  {
    step_index: 3,
    source: 'MODEL',
    type: 'PLANNER_RESPONSE',
    created_at: '2026-01-01T10:00:05Z',
    model: 'test-model',
    input_tokens: 120,
    output_tokens: 80,
    content: [
      '## Summary',
      '',
      'Inline math $E = mc^2$ and currency $100.',
      '',
      '$$',
      'a^2 + b^2 = c^2',
      '$$',
      '',
      '> [!NOTE]',
      '> Alert body with <script>alert(1)</script> escaped.',
      '',
      '| Name | Value |',
      '| :--- | ---: |',
      '| Foo | 42 |',
      '',
      '```js',
      'const x = 1; // comment',
      'console.log(x);',
      '```',
      '',
      '```mermaid',
      'flowchart LR',
      '  A[Start] --> B[End]',
      '```',
    ].join('\n'),
  },
  {
    step_index: 4,
    source: 'USER_EXPLICIT',
    type: 'USER_INPUT',
    created_at: '2026-01-01T10:01:00Z',
    content: '<USER_REQUEST>\nSecond question\n</USER_REQUEST>',
  },
  {
    step_index: 5,
    source: 'MODEL',
    type: 'PLANNER_RESPONSE',
    created_at: '2026-01-01T10:01:05Z',
    model: 'test-model',
    input_tokens: 50,
    output_tokens: 30,
    content: 'Second reply text.',
  },
];

fs.writeFileSync(
  path.join(logsDir, 'transcript_full.jsonl'),
  steps.map((s) => JSON.stringify(s)).join('\n') + '\n',
  'utf8',
);

const testEnv = {
  ...process.env,
  HOME: tmpHome,
  USERPROFILE: tmpHome,
  ANTIGRAVITY_LS_ADDRESS: '',
  ANTIGRAVITY_CSRF_TOKEN: '',
  ANTIGRAVITY_CONVERSATION_ID: '',
};

function runNode(args, env = testEnv) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => { stdout += c; });
    child.stderr.on('data', (c) => { stderr += c; });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`Exit ${code}: ${stderr || stdout}`));
    });
  });
}

try {
  const cli = path.join(ROOT, 'scripts', 'export-html.mjs');

  // 1. CLI --list
  const listRes = await runNode([cli, '--list']);
  assert.ok(listRes.stdout.includes(convId), 'list output should include synthetic convId');

  // 2. CLI default (reply-only)
  const defPath = path.join(outDir, 'default.html');
  const defOut = JSON.parse((await runNode([cli, '--conv', convId, '--out', defPath])).stdout);
  assert.equal(defOut.ok, true);
  assert.equal(defOut.thinkingBlocks, 0);
  assert.equal(defOut.toolBlocks, 0);
  assert.equal(defOut.hasMath, true);
  assert.equal(defOut.hasMermaid, true);
  assert.ok(defOut.scope.includes('仅回复'), `unexpected scope: ${defOut.scope}`);

  const defHtml = fs.readFileSync(defPath, 'utf8');
  assert.equal((defHtml.match(/class="msg msg-user"/g) || []).length, 0);
  assert.ok(!defHtml.includes('<script>alert(1)</script>'), 'XSS payload must be escaped');
  assert.ok(defHtml.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(defHtml.includes('class="math-display"'));
  assert.ok(defHtml.includes('class="math-inline"'));
  assert.ok(defHtml.includes('class="mermaid-block"'));
  assert.ok(defHtml.includes('class="alert alert-note"'));
  assert.ok(defHtml.includes('class="table-wrap"'));
  assert.ok(defHtml.includes('class="tok-k"'));
  assert.equal((defHtml.match(/\x00PH\d+\x00|\x01IP\d+\x01/g) || []).length, 0);

  // 3. CLI --full-content
  const fullPath = path.join(outDir, 'full.html');
  const fullOut = JSON.parse((await runNode([cli, '--conv', convId, '--full-content', '--out', fullPath])).stdout);
  assert.equal(fullOut.thinkingBlocks, 1);
  assert.equal(fullOut.toolBlocks, 1);
  const fullHtml = fs.readFileSync(fullPath, 'utf8');
  assert.equal((fullHtml.match(/class="msg msg-user"/g) || []).length, 2);
  assert.ok(!fullHtml.includes('secret meta'), 'ADDITIONAL_METADATA must be stripped');

  // 4. Sidecar UI server smoke test
  const port = 43995;
  const token = 'smoke-token';
  const sidecarPath = path.join(ROOT, 'sidecars', 'exporter', 'main.mjs');
  const sidecar = spawn(process.execPath, [sidecarPath], {
    env: {
      ...testEnv,
      ANTIGRAVITY_SIDECAR_WEB_PORT: String(port),
      ANTIGRAVITY_SIDECAR_UI_TOKEN: token,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('sidecar startup timeout')), 5000);
    sidecar.stdout.on('data', (d) => {
      if (String(d).includes('listening')) {
        clearTimeout(timer);
        resolve();
      }
    });
    sidecar.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`sidecar exited early: ${code}`));
    });
  });

  try {
    const base = `http://127.0.0.1:${port}`;
    const headers = { 'X-Sidecar-Token': token, 'Content-Type': 'application/json' };

    const homeRes = await fetch(`${base}/`);
    assert.equal(homeRes.status, 200);
    const homeHtml = await homeRes.text();
    assert.ok(homeHtml.includes('id="opt-reply-only" checked'));
    assert.ok(homeHtml.includes('id="btn-pick-dir"'));

    // Inline script must parse cleanly
    const sStart = homeHtml.indexOf('<script>', homeHtml.indexOf('</head>')) + '<script>'.length;
    const sEnd = homeHtml.lastIndexOf('</script>');
    new Function(homeHtml.slice(sStart, sEnd));

    assert.equal((await fetch(`${base}/api/conversations`)).status, 401);
    assert.equal((await fetch(`${base}/api/pick-folder`, { method: 'POST', body: '{}' })).status, 401);

    const convsRes = await fetch(`${base}/api/conversations`, { headers });
    assert.equal(convsRes.status, 200);
    const convsJson = await convsRes.json();
    assert.equal(convsJson.conversations.length, 1);
    assert.equal(convsJson.conversations[0].id, convId);

    const turnsRes = await fetch(`${base}/api/conversation?id=${convId}`, { headers });
    assert.equal(turnsRes.status, 200);
    const turnsJson = await turnsRes.json();
    assert.equal(turnsJson.turns.length, 2);

    const expRes = await fetch(`${base}/api/export`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ convId, turnIndices: [2], outDir }),
    });
    assert.equal(expRes.status, 200);
    const expJson = await expRes.json();
    assert.equal(expJson.ok, true);
    assert.equal(expJson.turnsExported, 1);
    assert.equal(expJson.thinkingBlocks, 0);

    const dlOk = await fetch(`${base}/api/download?path=${encodeURIComponent(expJson.output)}`, { headers });
    assert.equal(dlOk.status, 200);
    assert.ok((await dlOk.text()).includes('Second reply text.'));

    const dlBlocked = await fetch(`${base}/api/download?path=${encodeURIComponent(path.join(tmpHome, 'nope.html'))}`, { headers });
    assert.equal(dlBlocked.status, 403);
  } finally {
    sidecar.kill();
  }

  console.log('ALL_SMOKE_TESTS_PASSED');
} finally {
  fs.rmSync(tmpHome, { recursive: true, force: true });
}
