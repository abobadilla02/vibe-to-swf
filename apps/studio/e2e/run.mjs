// Real-browser end-to-end check. Manual (not part of `npm test`): it needs Chrome.
//
//   npm run e2e -w apps/studio
//   CHROME_PATH=/path/to/chrome npm run e2e -w apps/studio
//
// What is real: the built Studio, the compile worker, Ruffle, and the actual
// generate handler (auth, validation, repair loop, compile, hash).
// What is faked: only the language model, which is scripted. Nothing here calls AWS.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHandler } from '@vts/generate';
import { compile, DEMO_A, DEMO_B } from '@vts/scene';
import puppeteer from 'puppeteer-core';
import { build, preview } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'e2e', 'out');
const API_KEY = 'e2e-key';
const CHROME =
  process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

if (!existsSync(CHROME)) {
  console.error(`Chrome not found at ${CHROME}. Set CHROME_PATH.`);
  process.exit(2);
}
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// ─── The real handler behind a tiny HTTP adapter, with a scripted model ───────

const scriptedModel = {
  async complete(_system, turns) {
    const request = turns[0].text;
    if (request.includes('invalid')) return { text: JSON.stringify({ ...DEMO_B, frameCount: 0 }) }; // never repairs
    if (request.includes('unsupported')) return { text: '{"unsupported":"Audio cannot be drawn."}' };
    // First try is wrong; after the repair turn it is right.
    return { text: JSON.stringify(turns.length === 1 ? { ...DEMO_B, frameCount: 0 } : DEMO_B) };
  },
};
const handler = createHandler({ env: { API_KEY }, llm: scriptedModel, log: () => {} });

const api = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks).toString('utf8');
  const result = await handler({
    rawPath: new URL(req.url, 'http://x').pathname,
    requestContext: { http: { method: req.method } },
    headers: req.headers,
    body: body === '' ? null : body,
  });
  res.writeHead(result.statusCode, result.headers);
  res.end(result.body);
});
await new Promise((r) => api.listen(0, '127.0.0.1', r));
const apiUrl = `http://127.0.0.1:${api.address().port}/generate`;

// ─── Build and serve the Studio ──────────────────────────────────────────────

execFileSync('node', ['scripts/copy-ruffle.mjs'], { cwd: root, stdio: 'ignore' });

// Build exactly like production: NO backend URL or key compiled in. The deployed site gets
// them from a config.json written at deploy time (REQ-STU-015), so the test does the same.
// envDir points at an empty directory so a developer's local .env cannot leak into the run.
delete process.env.VITE_GENERATE_URL;
delete process.env.VITE_API_KEY;
await build({
  root,
  envDir: join(out, 'no-env'),
  logLevel: 'error',
  build: { outDir: join(out, 'dist'), emptyOutDir: true, sourcemap: false },
});
writeFileSync(join(out, 'dist', 'config.json'), JSON.stringify({ generateUrl: apiUrl, apiKey: API_KEY }));
const server = await preview({
  root,
  logLevel: 'error',
  build: { outDir: join(out, 'dist') },
  preview: { host: '127.0.0.1', port: 0, strictPort: false },
});
const siteUrl = server.resolvedUrls.local[0];

// ─── Tiny test harness ───────────────────────────────────────────────────────

const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass: Boolean(pass), detail });
  console.log(`${pass ? '  ok  ' : ' FAIL '} ${name}${pass || detail === '' ? '' : `\n         ${detail}`}`);
};
const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--hide-scrollbars'],
  defaultViewport: { width: 1280, height: 1500 },
});

async function newPage(options = {}) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));
  if (options.reducedMotion) {
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  }
  await page.goto(siteUrl, { waitUntil: 'networkidle0' });
  return { page, errors };
}

const status = (page) => page.$eval('[role=status]', (el) => el.textContent.trim());
const waitStatus = (page, re, timeout = 30000) =>
  page.waitForFunction(
    (src) => new RegExp(src).test(document.querySelector('[role=status]')?.textContent ?? ''),
    { timeout },
    re.source,
  );

async function button(page, name) {
  const handle = await page.waitForFunction(
    (n) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === n && !b.disabled),
    { timeout: 15000 },
    name,
  );
  return handle.asElement();
}
const click = async (page, name) => (await button(page, name)).click();

const setTextarea = (page, selector, value) =>
  page.evaluate(
    (sel, v) => {
      const el = document.querySelector(sel);
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    },
    selector,
    value,
  );
const editorText = (page) => page.$eval('textarea.editor', (el) => el.value);
const selection = (page) =>
  page.$eval('textarea.editor', (el) => ({
    start: el.selectionStart,
    end: el.selectionEnd,
    text: el.value.slice(el.selectionStart, el.selectionEnd),
  }));
const previewShot = async (page) => (await page.$('[data-testid=preview]')).screenshot();

/**
 * Measure the screenshot instead of guessing from its file size: how many bright
 * green pixels there are, and in how many of 8 horizontal bands they appear.
 * Rain that falls everywhere fills many bands; a single moving line fills one.
 */
/**
 * The stage colour of a preview screenshot: the most common colour among four points
 * just inside its corners (a streak can cover one point, rarely more).
 */
const stageColor = (page, png) =>
  page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const m = 8;
    const points = [[m, m], [img.width - m, m], [m, img.height - m], [img.width - m, img.height - m]];
    const seen = new Map();
    for (const [x, y] of points) {
      const [r, g, b] = ctx.getImageData(x, y, 1, 1).data;
      const key = `${r},${g},${b}`;
      seen.set(key, (seen.get(key) ?? 0) + 1);
    }
    const [best] = [...seen.entries()].sort((a, c) => c[1] - a[1]);
    return best[0].split(',').map(Number);
  }, png.toString('base64'));
const near = (rgb, want, tolerance = 4) => rgb.every((v, i) => Math.abs(v - want[i]) <= tolerance);

/**
 * Bounding box and count of the pixels near `want` in a screenshot. Used to measure what
 * Ruffle actually drew: a stroke's width, whether its ends have caps, how it rotates and scales.
 */
const colorBox = (page, png, want, tolerance = 40) =>
  page.evaluate(async (b64, target, tol) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let minX = Infinity, minY = Infinity, maxX = -1, maxY = -1, count = 0;
    for (let y = 0; y < canvas.height; y++) {
      for (let x = 0; x < canvas.width; x++) {
        const i = (y * canvas.width + x) * 4;
        if (Math.abs(data[i] - target[0]) <= tol && Math.abs(data[i + 1] - target[1]) <= tol && Math.abs(data[i + 2] - target[2]) <= tol) {
          count++;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    return count === 0 ? { count: 0, width: 0, height: 0 } : { count, width: maxX - minX + 1, height: maxY - minY + 1, minX, minY, maxX, maxY };
  }, png.toString('base64'), want, tolerance);

const greenStats = (page, png) =>
  page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const bands = new Array(8).fill(0);
    let bright = 0;
    for (let y = 0; y < canvas.height; y++) {
      for (let x = 0; x < canvas.width; x++) {
        const i = (y * canvas.width + x) * 4;
        if (data[i + 1] > 200 && data[i] < 120 && data[i + 2] < 80) {
          bright++;
          bands[Math.min(7, Math.floor((y / canvas.height) * 8))]++;
        }
      }
    }
    return { bright, bandsUsed: bands.filter((n) => n >= 6).length };
  }, png.toString('base64'));

async function waitForDownload(dir, ms = 10000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const files = readdirSync(dir).filter((f) => f.endsWith('.swf'));
    if (files.length > 0) return files[0];
    await sleep(100);
  }
  return null;
}

try {
  // ── 1. Load ────────────────────────────────────────────────────────────────
  console.log('\nLoad');
  const { page, errors } = await newPage();
  check('page title and heading', (await page.title()) === 'Vibe-to-SWF Studio' && (await page.$eval('h1', (e) => e.textContent)) === 'Vibe-to-SWF');
  check('initial status is idle', /Ready\. Describe an animation/.test(await status(page)));

  // ── 2. Example A: compile in a worker, play in Ruffle ──────────────────────
  console.log('\nExample A (browser worker + Ruffle)');
  await click(page, 'Neon digital rain');
  await waitStatus(page, /^Ready: Neon digital rain/);
  const expectedA = compile(DEMO_A, { format: 'cws' });
  const shownHash = await page.$eval('.build-info code', (e) => e.getAttribute('title'));
  check('worker hash equals the hash computed in Node', shownHash === expectedA.hash, `${shownHash} vs ${expectedA.hash}`);
  check('manifest shows 60 frames at 24 fps', /60 frames at 24 fps/.test(await page.$eval('.build-info', (e) => e.textContent)));

  await page.waitForSelector('.ruffle-player', { timeout: 15000 });
  await sleep(1500);
  const shot1 = await previewShot(page);
  await sleep(450);
  const shot2 = await previewShot(page);
  writeFileSync(join(out, 'example-a.png'), shot2);
  const green = await greenStats(page, shot2);
  check('Ruffle draws bright green rain', green.bright > 200, JSON.stringify(green));
  check('the rain fills the canvas vertically, not one line', green.bandsUsed >= 5, `bright green appears in ${green.bandsUsed} of 8 bands`);
  check('the animation moves between frames', !shot1.equals(shot2));

  // ── 3. Pause / Play ────────────────────────────────────────────────────────
  console.log('\nPause and play');
  await click(page, 'Pause');
  await sleep(400);
  const p1 = await previewShot(page);
  await sleep(600);
  const p2 = await previewShot(page);
  check('paused preview is frozen', p1.equals(p2));
  check('the control now reads "Play" and is pressed', (await page.$eval('button[aria-pressed]', (b) => `${b.textContent.trim()}|${b.getAttribute('aria-pressed')}`)) === 'Play|true');
  await click(page, 'Play');
  await sleep(400);
  const q1 = await previewShot(page);
  await sleep(500);
  const q2 = await previewShot(page);
  check('playing again moves', !q1.equals(q2));

  // ── 4. Export is exactly what is previewed ─────────────────────────────────
  console.log('\nExport');
  const dl = mkdtempSync(join(tmpdir(), 'vts-e2e-'));
  const cdp = await page.createCDPSession();
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl });
  await click(page, 'Export SWF');
  const file = await waitForDownload(dl);
  check('a .swf file was downloaded', file !== null);
  if (file !== null) {
    const bytes = readFileSync(join(dl, file));
    check('file name is <slug>-<hash12>.swf', file === `neon-digital-rain-${expectedA.hash.slice(0, 12)}.swf`, file);
    check('downloaded bytes equal the Node build, byte for byte', Buffer.from(expectedA.swfBytes).equals(bytes));
    check('downloaded SHA-256 equals the hash shown in the page', sha(bytes) === shownHash);
    check('file starts with the CWS signature', bytes.subarray(0, 3).toString() === 'CWS');
  }

  // ── 5. Switching format recompiles what is previewed ───────────────────────
  console.log('\nFormat switch');
  rmSync(dl, { recursive: true, force: true });
  mkdirSync(dl);
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl });
  await (await page.waitForSelector('input[value=fws]')).click();
  await waitStatus(page, /FWS\.$/);
  const expectedFws = compile(DEMO_A, { format: 'fws' });
  await click(page, 'Export SWF');
  const fwsFile = await waitForDownload(dl);
  const fwsBytes = fwsFile === null ? Buffer.alloc(0) : readFileSync(join(dl, fwsFile));
  check('FWS export is the uncompressed build', fwsFile !== null && Buffer.from(expectedFws.swfBytes).equals(fwsBytes));
  // The first tag follows the 8-byte header, the frame-size RECT (5-bit Nbits, then four
  // Nbits-wide fields, padded to a byte), a 2-byte frame rate and a 2-byte frame count.
  const rectBytes = Math.ceil((5 + 4 * (fwsBytes[8] >> 3)) / 8);
  const firstTag = 8 + rectBytes + 2 + 2;
  check(
    'the downloaded file itself carries SetBackgroundColor #101018 as its first tag',
    Array.from(fwsBytes.subarray(firstTag, firstTag + 5)).join(',') === [0x43, 0x02, 0x10, 0x10, 0x18].join(','),
    `bytes at ${firstTag}: ${Array.from(fwsBytes.subarray(firstTag, firstTag + 5)).join(',')}`,
  );
  check('FWS is larger than CWS', expectedFws.swfBytes.byteLength > expectedA.swfBytes.byteLength);
  await (await page.waitForSelector('input[value=cws]')).click();
  await waitStatus(page, /CWS\.$/);
  rmSync(dl, { recursive: true, force: true });

  // ── 5b. The stage colour comes from the file, not from the player ──────────
  console.log('\nBackground (REQ-STU-014)');
  const withBackground = await editorText(page);
  await sleep(300);
  check('with background "#101018" the stage renders as that colour', near(await stageColor(page, await previewShot(page)), [16, 16, 24]));
  check('the example spec carries its own background setting', withBackground.includes('"background": "#101018"'));

  const noBackground = withBackground.replace(/\n  "background": "#101018",/, '');
  check('(test setup) the background line was removed', noBackground !== withBackground);
  await setTextarea(page, 'textarea.editor', noBackground);
  await click(page, 'Compile spec');
  await waitStatus(page, /^Ready:/);
  await sleep(1200);
  const whiteShot = await previewShot(page);
  writeFileSync(join(out, 'no-background.png'), whiteShot);
  const white = await stageColor(page, whiteShot);
  check('without a background the same animation renders on a white stage, like any other player', near(white, [255, 255, 255]), `corner colour ${white}`);

  await setTextarea(page, 'textarea.editor', withBackground);
  await click(page, 'Compile spec');
  await waitStatus(page, /^Ready:/);
  await sleep(1200);
  check('restoring the background brings the dark stage back', near(await stageColor(page, await previewShot(page)), [16, 16, 24]));

  // ── 6. Demo C: hand-edit, diagnostics, jump to the problem ─────────────────
  console.log('\nDemo C (diagnostics you can repair)');
  const original = await editorText(page);
  await setTextarea(page, 'textarea.editor', original.replace('"frameCount": 60', '"frameCount": 0'));
  await click(page, 'Compile spec');
  await waitStatus(page, /frameCount|must be/i);
  check('status shows the error', (await page.$eval('.status', (e) => e.classList.contains('status-error'))));
  check('the last good preview is kept and labelled', (await page.evaluate(() => document.body.textContent)).includes('Showing the last successful build.'));
  const problemText = await page.$eval('ul.problems', (e) => e.textContent);
  check('problem lists the JSON Pointer /frameCount', problemText.includes('/frameCount'), problemText);
  await (await page.waitForSelector('button.problem')).click();
  const sel = await selection(page);
  check('clicking the problem selects the offending value in the editor', sel.text === '0', JSON.stringify(sel));
  check('focus moved to the editor', await page.evaluate(() => document.activeElement?.classList.contains('editor')));
  await page.screenshot({ path: join(out, 'demo-c-problems.png') });

  await setTextarea(page, 'textarea.editor', '{\n  "version": "1.0",\n  "seed": }\n');
  await click(page, 'Compile spec');
  await page.waitForFunction(() => document.body.textContent.includes('JSON_SYNTAX'), { timeout: 10000 });
  const syntax = await page.$eval('button.problem', (e) => e.textContent);
  check('syntax error reports line and column', /Line 3, column 11/.test(syntax), syntax);
  await (await page.waitForSelector('button.problem')).click();
  const syn = await selection(page);
  check('clicking a syntax error selects the offending character', syn.text === '}', JSON.stringify(syn));

  await setTextarea(page, 'textarea.editor', original);
  await click(page, 'Compile spec');
  await waitStatus(page, /^Ready:/);
  check('restoring the spec compiles again and clears the problems', (await page.$('button.problem')) === null);

  // ── 7. Generate: the model is wrong once, the compiler sends it back ───────
  console.log('\nGenerate (real handler, scripted model)');
  await page.focus('#prompt');
  await page.keyboard.type('three rainbow rings that spin');
  await click(page, 'Generate');
  await page.waitForSelector('[data-testid=hash-check]', { timeout: 30000 });
  check('shows "Identical bytes in browser and server"', (await page.$eval('[data-testid=hash-check]', (e) => e.textContent)).includes('Identical bytes in browser and server'));
  const attemptsText = await page.$eval('#attempts-heading ~ ol', (e) => e.textContent);
  check('attempt 1 was rejected and attempt 2 accepted', /Attempt 1:\s*rejected, 1 problem/.test(attemptsText) && /Attempt 2:\s*accepted/.test(attemptsText), attemptsText);
  check('the rejected attempt names /frameCount', attemptsText.includes('/frameCount'));
  check('the generated spec is in the editor', (await editorText(page)).includes('"frameCount": 90'));
  const serverHash = compile(DEMO_B, { format: 'cws' }).hash;
  check('browser hash equals the server-reported hash', (await page.$eval('.build-info code', (e) => e.getAttribute('title'))) === serverHash);
  await sleep(1200);
  await (await page.$('[data-testid=preview]')).screenshot({ path: join(out, 'generated.png') });

  // Editing the spec makes the server comparison not applicable, honestly.
  await setTextarea(page, 'textarea.editor', (await editorText(page)).replace('"seed": 7', '"seed": 8'));
  await click(page, 'Compile spec');
  await waitStatus(page, /^Ready:/);
  check('the identical-bytes badge disappears once the spec is edited', (await page.$('[data-testid=hash-check]')) === null);

  // ── 8. Generate failures ───────────────────────────────────────────────────
  console.log('\nGenerate failures');
  await page.$eval('#prompt', (el) => (el.value = ''));
  await setTextarea(page, '#prompt', 'an invalid request');
  await click(page, 'Generate');
  await waitStatus(page, /could not produce a valid Scene Spec/);
  check('invalid: the last attempt is placed in the editor', (await editorText(page)).includes('"frameCount": 0'));
  check('invalid: its problems are listed', (await page.$('button.problem')) !== null);
  check('invalid: all 3 attempts are shown as rejected', ((await page.$eval('#attempts-heading ~ ol', (e) => e.textContent)).match(/rejected/g) ?? []).length === 3);
  await page.screenshot({ path: join(out, 'generate-invalid.png') });

  await setTextarea(page, '#prompt', 'an unsupported song');
  await click(page, 'Generate');
  await waitStatus(page, /Audio cannot be drawn/);
  check('unsupported: the model\u2019s reason is shown', /can.t be drawn here: Audio cannot be drawn\./.test(await status(page)));

  // ── 9. Accessibility basics ────────────────────────────────────────────────
  console.log('\nAccessibility');
  const audit = await page.evaluate(() => {
    const name = (el) => {
      const labelledby = el.getAttribute('aria-labelledby');
      if (labelledby) return labelledby.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ').trim();
      return (el.getAttribute('aria-label') || el.labels?.[0]?.textContent || el.textContent || '').trim();
    };
    const interactive = [...document.querySelectorAll('button, input, textarea, select, a[href]')];
    return {
      unnamed: interactive.filter((el) => name(el) === '').map((el) => el.outerHTML.slice(0, 80)),
      h1: document.querySelectorAll('h1').length,
      lang: document.documentElement.lang,
      live: document.querySelector('[role=status][aria-live=polite]') !== null,
      imgsUnlabelled: [...document.querySelectorAll('[role=img]')].filter((el) => !el.getAttribute('aria-label')).length,
      duplicateIds: [...document.querySelectorAll('[id]')].map((e) => e.id).filter((id, i, a) => a.indexOf(id) !== i),
    };
  });
  check('every control has an accessible name', audit.unnamed.length === 0, audit.unnamed.join(' | '));
  check('one h1, a lang attribute, a polite live status region', audit.h1 === 1 && audit.lang === 'en' && audit.live);
  check('the preview has an accessible description', audit.imgsUnlabelled === 0);
  check('no duplicate ids', audit.duplicateIds.length === 0, audit.duplicateIds.join(','));

  await page.reload({ waitUntil: 'networkidle0' });
  await page.keyboard.press('Tab');
  check('the first Tab stop is the skip link', await page.evaluate(() => document.activeElement?.textContent === 'Skip to preview'));
  await page.keyboard.press('Tab');
  check('the second Tab stop is the prompt', await page.evaluate(() => document.activeElement?.id === 'prompt'));

  // Chrome logs every non-2xx fetch as a console error. Exactly two are expected
  // here: the 422s from the "invalid" and "unsupported" scenarios. Anything else is a bug.
  const expected422 = errors.filter((e) => /status of 422/.test(e));
  const unexpected = errors.filter((e) => !/status of 422/.test(e));
  check('the two expected 422 responses were logged', expected422.length === 2, `${expected422.length}`);
  check('no other console or page errors', unexpected.length === 0, unexpected.join('\n         '));
  await page.close();

  // ── 9b. Runtime config: the deployed mechanism, and its failure modes ──────
  console.log('\nRuntime config (REQ-STU-015)');
  const bundle = readdirSync(join(out, 'dist', 'assets')).filter((f) => f.endsWith('.js'));
  const baked = bundle.some((f) => readFileSync(join(out, 'dist', 'assets', f), 'utf8').includes(apiUrl));
  check('the backend URL is NOT compiled into the JavaScript bundle', !baked);
  const withCfg = await browser.newPage();
  await withCfg.goto(siteUrl, { waitUntil: 'networkidle0' });
  await withCfg.waitForSelector('#prompt');
  await withCfg.type('#prompt', 'x');
  check(
    'a page that fetched config.json has Generate enabled',
    await withCfg.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Generate')?.disabled === false),
  );
  await withCfg.close();

  // Missing file (as in plain local development with no .env): generation is cleanly off.
  const noCfg = await browser.newPage();
  await noCfg.setRequestInterception(true);
  noCfg.on('request', (req) =>
    req.url().endsWith('/config.json') ? req.respond({ status: 404, body: 'not found' }) : req.continue(),
  );
  await noCfg.goto(siteUrl, { waitUntil: 'networkidle0' });
  await noCfg.waitForSelector('#prompt');
  check('with no config.json the app still loads', (await noCfg.title()) === 'Vibe-to-SWF Studio');
  check('and Generate is disabled with an explanation', await noCfg.evaluate(() => {
    const generate = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Generate');
    return generate?.disabled === true && document.body.textContent.includes('not available on this site');
  }));
  await (await (async () => { const h = await noCfg.waitForFunction(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Neon digital rain' && !b.disabled)); return h.asElement(); })()).click();
  await noCfg.waitForFunction(() => /^Ready: Neon digital rain/.test(document.querySelector('[role=status]')?.textContent ?? ''), { timeout: 30000 });
  check(
    'examples still compile and report their size without a backend',
    /^Ready: Neon digital rain, [\d.]+ KB CWS\.$/.test(await noCfg.$eval('[role=status]', (e) => e.textContent.trim())),
  );
  await noCfg.close();

  // A server that answers a missing file with index.html (a common SPA host setting).
  const htmlCfg = await browser.newPage();
  await htmlCfg.setRequestInterception(true);
  htmlCfg.on('request', (req) =>
    req.url().endsWith('/config.json')
      ? req.respond({ status: 200, contentType: 'text/html', body: '<!doctype html><html></html>' })
      : req.continue(),
  );
  await htmlCfg.goto(siteUrl, { waitUntil: 'networkidle0' });
  await htmlCfg.waitForSelector('#prompt');
  check('an HTML reply in place of config.json is ignored, not crashed on', (await htmlCfg.title()) === 'Vibe-to-SWF Studio');
  await htmlCfg.close();

  // ── 9c. Bring your own model: no backend, any assistant (REQ-STU-016..022) ──
  console.log('\nBring your own model');
  const origin = new URL(siteUrl).origin;
  await browser.defaultBrowserContext().overridePermissions(origin, ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']);
  const openNoConfig = async () => {
    const p = await browser.newPage();
    await p.setRequestInterception(true);
    p.on('request', (req) => (req.url().endsWith('/config.json') ? req.respond({ status: 404, body: 'not found' }) : req.continue()));
    await p.goto(siteUrl, { waitUntil: 'networkidle0' });
    await p.waitForSelector('#prompt');
    await p.bringToFront(); // the Clipboard API refuses an unfocused document
    return p;
  };
  const clipboard = (p) => p.evaluate(() => navigator.clipboard.readText());
  const classOf = (p, name) =>
    p.evaluate((n) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === n)?.className, name);

  const byo = await openNoConfig();
  check('without a backend, "Copy prompt kit" is the primary action', (await classOf(byo, 'Copy prompt kit')) === 'primary');
  check('and Generate is not', (await classOf(byo, 'Generate')) === 'secondary');

  // The kit: system prompt + the user's request in tags + the closing line.
  await byo.type('#prompt', 'rain <script> & </request> glow');
  await click(byo, 'Copy prompt kit');
  await byo.waitForFunction(() => document.body.textContent.includes('Prompt kit: copied to the clipboard.'), { timeout: 5000 });
  const kit = await clipboard(byo);
  check('the kit starts with the system prompt', kit.startsWith('You turn a short description of an animation into a Scene Spec'));
  check('it carries both worked examples', kit.includes(JSON.stringify(DEMO_A)) && kit.includes(JSON.stringify(DEMO_B)));
  check(
    'the request is escaped and cannot close its tag',
    kit.includes('<request>\nrain &lt;script&gt; & &lt;/request&gt; glow\n</request>'),
  );
  check('it ends with the one-line reply instruction', kit.endsWith('Reply with the JSON object only.'));
  check('copying the kit is announced in a live region', (await byo.$$eval('[role=status]', (els) => els.map((e) => e.textContent))).some((t) => t.includes('Prompt kit: copied')));

  // Paste a typical chat reply: a sentence, a code fence, a sentence.
  const reply = `Sure! Here is your animation:\n\`\`\`json\n${JSON.stringify(DEMO_B)}\n\`\`\`\nLet me know if you want changes.`;
  await setTextarea(byo, 'textarea.editor', reply);
  await click(byo, 'Compile spec');
  await waitStatus(byo, /^Ready:/);
  check('a fenced reply compiles', /^Ready: /.test(await status(byo)), await status(byo));
  check('the editor now holds just the pretty-printed object', (await editorText(byo)) === JSON.stringify(DEMO_B, null, 2));
  check('the user is told the object was extracted', (await byo.evaluate(() => document.body.textContent)).includes('Extracted the JSON object from the pasted text.'));
  check('the bytes equal compiling the spec directly', (await byo.$eval('.build-info code', (e) => e.getAttribute('title'))) === compile(DEMO_B, { format: 'cws' }).hash);
  await sleep(1200);
  check('the pasted file shows its own stage colour', near(await stageColor(byo, await previewShot(byo)), [16, 16, 24]));
  await byo.screenshot({ path: join(out, 'byo-pasted.png') });

  // Editing clears the extraction notice.
  await setTextarea(byo, 'textarea.editor', (await editorText(byo)).replace('"seed": 7', '"seed": 9'));
  check('editing clears the notice', !(await byo.evaluate(() => document.body.textContent)).includes('Extracted the JSON object'));

  // A reply with a mistake: the fix request carries the diagnostics back.
  const wrong = { ...DEMO_B, frameCount: 0 };
  await setTextarea(byo, 'textarea.editor', `Done.\n\`\`\`\n${JSON.stringify(wrong)}\n\`\`\``);
  await click(byo, 'Compile spec');
  await waitStatus(byo, /frameCount|must be/i);
  await click(byo, 'Copy fix request');
  await byo.waitForFunction(() => document.body.textContent.includes('Fix request: copied to the clipboard.'), { timeout: 5000 });
  const fix = await clipboard(byo);
  check('the fix request says the reply was rejected', fix.startsWith('Your previous reply was rejected.'));
  check('and lists the JSON Pointer of the problem', fix.includes('"path":"/frameCount"'), fix);
  check('and asks for the complete corrected object', fix.includes('reply with the complete corrected JSON object only'));

  // Text with no object at all is a plain syntax error, not an extraction.
  await setTextarea(byo, 'textarea.editor', 'I could not do that, sorry.');
  await click(byo, 'Compile spec');
  await byo.waitForFunction(() => document.body.textContent.includes('JSON_SYNTAX'), { timeout: 10000 });
  check('text with no JSON object reports a syntax error', (await byo.$eval('button.problem', (e) => e.textContent)).includes('JSON_SYNTAX'));
  check('and says nothing was extracted', !(await byo.evaluate(() => document.body.textContent)).includes('Extracted the JSON object'));

  // Clipboard refused: the text is shown, selected, instead.
  await byo.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('denied')) }, configurable: true });
  });
  await click(byo, 'Copy prompt kit');
  await byo.waitForSelector('#fallback-heading', { timeout: 5000 });
  const shown = await byo.evaluate(() => {
    const ta = document.querySelector('#fallback-heading ~ textarea');
    return { value: ta.value, selected: ta.selectionEnd - ta.selectionStart, focused: document.activeElement === ta };
  });
  check('a refused clipboard shows the kit instead', shown.value.startsWith('You turn a short description') && shown.value.endsWith('Reply with the JSON object only.'));
  check('the text is selected and focused for a manual copy', shown.selected === shown.value.length && shown.focused);
  await click(byo, 'Close');
  check('the fallback can be closed', (await byo.$('#fallback-heading')) === null);
  await byo.close();

  // With a backend configured, Generate stays the primary action.
  const withBackend = await browser.newPage();
  await withBackend.goto(siteUrl, { waitUntil: 'networkidle0' });
  await withBackend.waitForSelector('#prompt');
  check('with a backend, Generate is primary and the kit is secondary', (await classOf(withBackend, 'Generate')) === 'primary' && (await classOf(withBackend, 'Copy prompt kit')) === 'secondary');
  await withBackend.close();

  // ── 9d. Strokes as Ruffle draws them (scene-keyframes REQ-KEY-003) ─────────
  console.log('\nStrokes in Ruffle');
  const strokeScene = (lines) => ({
    version: '1.0',
    seed: 1,
    canvas: { width: 300, height: 300 },
    background: '#101018',
    frameRate: 24,
    frameCount: 2,
    layers: lines.map((l, i) => ({
      id: `l${i}`,
      generator: 'grid',
      params: {
        cols: 1,
        rows: 1,
        spacingX: 1,
        spacingY: 1,
        offsetX: l.at[0],
        offsetY: l.at[1],
        ...(l.rotate === undefined && l.scale === undefined
          ? {}
          : {
              animate: [
                ...(l.rotate === undefined ? [] : [{ property: 'rotate', from: l.rotate, to: l.rotate, easing: 'linear' }]),
                ...(l.scale === undefined ? [] : [{ property: 'scale', from: l.scale, to: l.scale, easing: 'linear' }]),
              ],
            }),
      },
      shape: { type: 'line', x2: l.to[0], y2: l.to[1], width: l.width, stroke: l.color },
    })),
  });
  const measure = async (p, spec) => {
    await setTextarea(p, 'textarea.editor', JSON.stringify(spec));
    await click(p, 'Compile spec');
    await waitStatus(p, /^Ready:/);
    await sleep(1000);
    return previewShot(p);
  };
  const CYAN = [0, 255, 255];
  const ORANGE = [255, 136, 0];
  const strokes = await openNoConfig();

  // A thin cyan reference of known length gives the on-screen scale (pixels per point).
  const reference = { at: [50, 30], to: [200, 0], width: 2, color: '#00ffff' };
  const scene1 = strokeScene([reference, { at: [50, 150], to: [200, 0], width: 20, color: '#ff8800' }]);
  const strokeShot = await measure(strokes, scene1);
  const ref1 = await colorBox(strokes, strokeShot, CYAN);
  const px = ref1.width / 202; // 200 long, plus a 2 wide cap if there is one: close enough for a ratio
  const orange1 = await colorBox(strokes, strokeShot, ORANGE);
  console.log(`  [info] scale ${px.toFixed(3)} px/pt; thick line box ${orange1.width} x ${orange1.height} px; reference ${ref1.width} x ${ref1.height}`);
  check('the stroke is drawn in its colour', orange1.count > 200, JSON.stringify(orange1));
  check('a 20 pt stroke is about 20 pt thick on screen', Math.abs(orange1.height - 20 * px) <= 0.15 * 20 * px + 2, `${orange1.height} px vs ${(20 * px).toFixed(1)}`);
  const capped = orange1.width > 200 * px + 10 * px; // butt ends would measure the bare 200 pt
  console.log(`  [info] line ends: ${capped ? 'extended past the end points (round or square caps)' : 'cut flat at the end points (butt caps)'}`);
  check('the stroke is as long as its end points say, plus the caps Ruffle draws', Math.abs(orange1.width - (capped ? 220 : 200) * px) <= 0.1 * 200 * px, `${orange1.width} px`);
  await strokes.screenshot({ path: join(out, 'strokes-thick.png') });

  // Thin: half a point is still visible, not dropped as a hairline.
  const thin = await measure(strokes, strokeScene([reference, { at: [50, 150], to: [200, 0], width: 0.5, color: '#ff8800' }]));
  const orangeThin = await colorBox(strokes, thin, ORANGE, 120);
  console.log(`  [info] 0.5 pt stroke: ${orangeThin.count} pixels, box ${orangeThin.width} x ${orangeThin.height}`);
  check('a 0.5 pt stroke is still drawn', orangeThin.count > 20 && orangeThin.width > 150 * px, JSON.stringify(orangeThin));

  // Rotation turns a horizontal line vertical, about its start point.
  const rotated = await measure(strokes, strokeScene([reference, { at: [150, 50], to: [0, 0.0001].map((v, i) => (i === 0 ? 200 : v)), width: 8, color: '#ff8800', rotate: 90 }]));
  const orangeRot = await colorBox(strokes, rotated, ORANGE);
  console.log(`  [info] rotated 90 degrees: box ${orangeRot.width} x ${orangeRot.height} at (${orangeRot.minX}, ${orangeRot.minY})`);
  check('rotating by 90 degrees makes a horizontal line vertical', orangeRot.height > 150 * px && orangeRot.width < 40 * px, JSON.stringify(orangeRot));
  const refRot = await colorBox(strokes, rotated, CYAN);
  const pivotBelow = orangeRot.minY >= refRot.minY; // the start is at the top (y = 50), the line goes DOWN
  check('it turns clockwise about its start: the line hangs down from the start', pivotBelow && orangeRot.minX > 0, JSON.stringify({ orangeRot, refRot }));

  // Scaling: does the stroke scale with the instance (a 2x scale doubles length and thickness)?
  const scaled = await measure(strokes, strokeScene([reference, { at: [50, 150], to: [100, 0], width: 10, color: '#ff8800', scale: 2 }]));
  const orangeScaled = await colorBox(strokes, scaled, ORANGE);
  console.log(`  [info] scale 2: box ${orangeScaled.width} x ${orangeScaled.height} (length 100, width 10 before scaling)`);
  check('scaling doubles the length', Math.abs(orangeScaled.width - 200 * px) <= 0.2 * 200 * px, `${orangeScaled.width}`);
  const thicknessScales = Math.abs(orangeScaled.height - 20 * px) <= 0.2 * 20 * px + 2;
  console.log(`  [info] stroke thickness ${thicknessScales ? 'scales with the instance' : 'stays fixed when the instance is scaled'}`);
  check('the stroke thickness follows one of the two known behaviours', thicknessScales || Math.abs(orangeScaled.height - 10 * px) <= 0.25 * 10 * px + 2, `${orangeScaled.height}`);
  // A track scene: one orange stick slides left to right and back over 48 frames (2 s at 24 fps).
  const slide = {
    version: '1.0',
    seed: 1,
    canvas: { width: 300, height: 300 },
    background: '#101018',
    frameRate: 24,
    frameCount: 48,
    layers: [
      {
        id: 'stick',
        generator: 'track',
        params: {
          elements: [
            {
              x: [{ frame: 0, value: 30 }, { frame: 24, value: 250, easing: 'easeInOut' }, { frame: 47, value: 30 }],
              y: [{ frame: 0, value: 100 }],
              rotate: [{ frame: 0, value: 0 }, { frame: 24, value: 45 }, { frame: 47, value: 0 }],
            },
          ],
        },
        shape: { type: 'line', x2: 0, y2: 100, width: 10, stroke: '#ff8800' },
      },
    ],
  };
  await setTextarea(strokes, 'textarea.editor', JSON.stringify(slide));
  await click(strokes, 'Compile spec');
  await waitStatus(strokes, /^Ready:/);
  const positions = [];
  for (let i = 0; i < 6; i++) {
    await sleep(300);
    positions.push((await colorBox(strokes, await previewShot(strokes), ORANGE)).minX);
  }
  console.log(`  [info] track scene, stick left edge over ~1.8 s: ${positions.join(', ')} px`);
  check('a track scene compiles and Ruffle draws it', positions.every((x) => x !== undefined && x >= 0), positions.join(','));
  check('the keyframed element moves across the stage', Math.max(...positions) - Math.min(...positions) > 60 * px, positions.join(','));
  await strokes.screenshot({ path: join(out, 'track-slide.png') });
  await strokes.close();

  // ── 10. Reduced motion starts paused ───────────────────────────────────────
  console.log('\nReduced motion');
  const rm = await newPage({ reducedMotion: true });
  await click(rm.page, 'Concentric rings');
  await waitStatus(rm.page, /^Ready:/);
  check('animation starts paused when the user prefers reduced motion', (await rm.page.$eval('button[aria-pressed]', (b) => b.textContent.trim())) === 'Play');
  await rm.page.close();
} catch (e) {
  check('e2e run completed without throwing', false, e instanceof Error ? e.stack : String(e));
} finally {
  await browser.close();
  await server.close();
  api.close();
}

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed. Screenshots: ${out}`);
process.exit(failed.length === 0 ? 0 : 1);
