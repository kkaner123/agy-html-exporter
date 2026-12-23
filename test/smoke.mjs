/**
 * Zero-dependency smoke tests for agy-html-exporter v1.3.0.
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
const convId2 = 'test-conv-002';
const outDir = path.join(tmpHome, 'out');
const batchOutDir = path.join(tmpHome, 'batch-out');
fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(batchOutDir, { recursive: true });

function writeConv(id, steps) {
  const dir = path.join(tmpHome, '.gemini', 'antigravity', 'brain', id, '.system_generated', 'logs');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'transcript_full.jsonl'), steps.map((s) => JSON.stringify(s)).join('\n') + '\n', 'utf8');
}

// Synthetic transcript with Markdown, math, currency, Mermaid, code, table, alert, and XSS payload
writeConv(convId, [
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
]);

writeConv(convId2, [
  {
    step_index: 0,
    source: 'USER_EXPLICIT',
    type: 'USER_INPUT',
    created_at: '2026-01-02T08:00:00Z',
    content: '<USER_REQUEST>\nBatch conversation two\n</USER_REQUEST>',
  },
  {
    step_index: 1,
    source: 'MODEL',
    type: 'PLANNER_RESPONSE',
    created_at: '2026-01-02T08:00:05Z',
    model: 'test-model',
    input_tokens: 30,
    output_tokens: 40,
    content: 'Batch reply content here.',
  },
]);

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
  assert.ok(listRes.stdout.includes(convId) && listRes.stdout.includes(convId2));

  // 2. CLI default (HTML reply-only) + custom title/subtitle + v1.3 reader features
  const defPath = path.join(outDir, 'default.html');
  const defOut = JSON.parse((await runNode([
    cli, '--conv', convId, '--title', 'Custom Title', '--subtitle', 'Team Share Copy', '--out', defPath,
  ])).stdout);
  assert.equal(defOut.ok, true);
  assert.equal(defOut.format, 'html');
  assert.equal(defOut.thinkingBlocks, 0);
  assert.equal(defOut.toolBlocks, 0);
  assert.equal(defOut.hasMath, true);
  assert.equal(defOut.hasMermaid, true);
  assert.ok(defOut.scope.includes('仅回复'), `unexpected scope: ${defOut.scope}`);

  const defHtml = fs.readFileSync(defPath, 'utf8');
  assert.equal((defHtml.match(/class="msg msg-user"/g) || []).length, 0);
  assert.ok(!defHtml.includes('<script>alert(1)</script>'), 'XSS payload must be escaped');
  assert.ok(defHtml.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(defHtml.includes('Custom Title') && defHtml.includes('Team Share Copy'));
  assert.ok(defHtml.includes('id="reading-progress-fill"'));
  assert.ok(defHtml.includes('id="search-bar"'));
  assert.ok(defHtml.includes('id="reader-popover"'));
  assert.ok(defHtml.includes('id="btn-copy-all-md"'));
  assert.ok(defHtml.includes('data-bookmark-turn="1"'));
  assert.ok(defHtml.includes('id="agy-export-payload"'));
  assert.ok(defHtml.includes('class="math-display"'));
  assert.ok(defHtml.includes('class="math-inline"'));
  assert.ok(defHtml.includes('class="mermaid-block"'));
  assert.ok(defHtml.includes('class="alert alert-note"'));
  assert.ok(defHtml.includes('class="table-wrap"'));
  assert.ok(defHtml.includes('class="tok-k"'));
  assert.equal((defHtml.match(/\x00PH\d+\x00|\x01IP\d+\x01/g) || []).length, 0);

  // Verify embedded inline script inside exported HTML parses cleanly
  const exportScriptStart = defHtml.indexOf('<script>\n(function () {');
  const exportScriptEnd = defHtml.indexOf('</script>', exportScriptStart);
  new Function(defHtml.slice(exportScriptStart + '<script>'.length, exportScriptEnd));

  // Verify JSON payload escaped closing script tag
  const payloadMatch = defHtml.match(/<script type="application\/json" id="agy-export-payload">([\s\S]*?)<\/script>/);
  assert.ok(payloadMatch, 'missing payload JSON script');
  const parsedPayload = JSON.parse(payloadMatch[1]);
  assert.equal(parsedPayload.convId, convId);
  assert.ok(parsedPayload.fullMarkdown.includes('## Summary'));

  // 3. CLI Markdown & JSON export
  const mdPath = path.join(outDir, 'export.md');
  const mdOut = JSON.parse((await runNode([cli, '--conv', convId, '--format', 'md', '--out', mdPath])).stdout);
  assert.equal(mdOut.format, 'md');
  const mdText = fs.readFileSync(mdPath, 'utf8');
  assert.ok(mdText.startsWith('---\n') && mdText.includes('## Turn 1') && mdText.includes('Second reply text.'));

  const jsonPath = path.join(outDir, 'export.json');
  const jsonOut = JSON.parse((await runNode([cli, '--conv', convId, '--format', 'json', '--full-content', '--out', jsonPath])).stdout);
  assert.equal(jsonOut.format, 'json');
  const jsonObj = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  assert.equal(jsonObj.schemaVersion, '1.3');
  assert.equal(jsonObj.turns.length, 2);
  assert.equal(jsonObj.turns[0].thinking.length, 1);
  assert.equal(jsonObj.turns[0].tools.length, 1);

  // 4. CLI --batch export + index.html
  const batchCliOut = JSON.parse((await runNode([
    cli, '--batch', `${convId},${convId2}`, '--format', 'html', '--out-dir', batchOutDir,
  ])).stdout);
  assert.equal(batchCliOut.ok, true);
  assert.equal(batchCliOut.exportedCount, 2);
  assert.ok(batchCliOut.indexPath && fs.existsSync(batchCliOut.indexPath));
  const idxHtml = fs.readFileSync(batchCliOut.indexPath, 'utf8');
  assert.ok(idxHtml.includes('id="archive-data"') && idxHtml.includes(convId) && idxHtml.includes(convId2));

  // 5. Sidecar UI server smoke test (v1.3.0 tabs + multi-format + batch API)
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
    assert.ok(homeHtml.includes('id="tab-batch"') && homeHtml.includes('id="fmt-md"') && homeHtml.includes('id="fmt-json"'));
    assert.ok(homeHtml.includes('id="opt-reply-only" checked') && homeHtml.includes('id="btn-pick-dir"'));

    const sStart = homeHtml.indexOf('<script>', homeHtml.indexOf('</head>')) + '<script>'.length;
    const sEnd = homeHtml.lastIndexOf('</script>');
    new Function(homeHtml.slice(sStart, sEnd));

    assert.equal((await fetch(`${base}/api/conversations`)).status, 401);
    assert.equal((await fetch(`${base}/api/pick-folder`, { method: 'POST', body: '{}' })).status, 401);
    assert.equal((await fetch(`${base}/api/batch-export`, { method: 'POST', body: '{}' })).status, 401);

    const convsJson = await (await fetch(`${base}/api/conversations`, { headers })).json();
    assert.equal(convsJson.conversations.length, 2);

    // Multi-format single export
    const multiRes = await fetch(`${base}/api/export`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        convId,
        formats: ['html', 'md', 'json'],
        turnIndices: [2],
        title: 'API Title',
        subtitle: 'API Subtitle',
        outDir,
      }),
    });
    assert.equal(multiRes.status, 200);
    const multiJson = await multiRes.json();
    assert.equal(multiJson.results.length, 3);
    assert.ok(multiJson.output.endsWith('.html'));

    // Batch export API
    const apiBatchDir = path.join(tmpHome, 'api-batch');
    const batchRes = await fetch(`${base}/api/batch-export`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ convIds: [convId, convId2], formats: ['html', 'md'], generateIndex: true, outDir: apiBatchDir }),
    });
    assert.equal(batchRes.status, 200);
    const batchJson = await batchRes.json();
    assert.equal(batchJson.ok, true);
    assert.equal(batchJson.exportedCount, 2);
    assert.equal(batchJson.fileCount, 5); // 2*2 + index.html
    assert.ok(fs.existsSync(batchJson.indexPath));

    const dlIndex = await fetch(`${base}/api/download?path=${encodeURIComponent(batchJson.indexPath)}`, { headers });
    assert.equal(dlIndex.status, 200);
    assert.ok((await dlIndex.text()).includes('Antigravity 对话归档'));

    const dlBlocked = await fetch(`${base}/api/download?path=${encodeURIComponent(path.join(tmpHome, 'nope.html'))}`, { headers });
    assert.equal(dlBlocked.status, 403);
  } finally {
    sidecar.kill();
  }

  console.log('ALL_V130_SMOKE_TESTS_PASSED');
} finally {
  fs.rmSync(tmpHome, { recursive: true, force: true });
}
