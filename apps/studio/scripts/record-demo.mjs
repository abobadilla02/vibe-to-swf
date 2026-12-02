#!/usr/bin/env node
/**
 * Record the browser part of the demo video, the same way every take.
 *
 *   npm run record-demo -w apps/studio                      # local static build (same as Vercel)
 *   npm run record-demo -w apps/studio -- https://your.vercel.app
 *   npm run record-demo -w apps/studio -- --no-captions     # clean take for your own voice-over
 *
 * Optional, for the "any AI assistant" segment:
 *   save a REAL reply from an assistant to apps/studio/demo/reply.txt, and set
 *   DEMO_ASSISTANT="<name of the assistant>" so the caption says where it came from.
 *   Without the file that segment is skipped: the video never shows a hand-written spec as model output.
 *
 * Output: apps/studio/demo/out/studio-demo.mp4 (H.264, 1920x1080), plus the raw .webm.
 * The Kiro part (specs, hooks, MCP) and your voice are recorded separately; see docs/DEMO_SCRIPT.md.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const demoDir = join(root, 'demo');
const out = join(demoDir, 'out');
const args = process.argv.slice(2);
const captions = !args.includes('--no-captions');
const targetUrl = args.find((a) => /^https?:\/\//.test(a));

const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
if (!existsSync(CHROME)) {
  console.error(`Chrome not found at ${CHROME}. Set CHROME_PATH.`);
  process.exit(2);
}
try {
  execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
} catch {
  console.error('ffmpeg is required for recording (brew install ffmpeg).');
  process.exit(2);
}
mkdirSync(out, { recursive: true });

// ─── The site: the given URL, or a local static build exactly like the Vercel one ──
let siteUrl = targetUrl;
let server = null;
if (siteUrl === undefined) {
  const { build, preview } = await import('vite');
  execFileSync('node', ['scripts/copy-ruffle.mjs'], { cwd: root, stdio: 'ignore' });
  delete process.env.VITE_GENERATE_URL;
  delete process.env.VITE_API_KEY;
  const noEnv = mkdtempSync(join(tmpdir(), 'vts-demo-env-'));
  const dist = join(out, 'dist');
  await build({ root, envDir: noEnv, logLevel: 'error', build: { outDir: dist, emptyOutDir: true, sourcemap: false } });
  server = await preview({ root, logLevel: 'error', build: { outDir: dist }, preview: { host: '127.0.0.1', port: 0, strictPort: false } });
  siteUrl = server.resolvedUrls.local[0];
}
console.log(`Recording ${siteUrl}${captions ? '' : ' (no captions)'}`);

const reply = existsSync(join(demoDir, 'reply.txt')) ? readFileSync(join(demoDir, 'reply.txt'), 'utf8') : null;
const assistant = process.env.DEMO_ASSISTANT ?? 'an AI assistant';

// ─── Browser ──────────────────────────────────────────────────────────────────
const W = 1920;
const H = 1080;
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--hide-scrollbars', `--window-size=${W},${H}`],
  defaultViewport: { width: W, height: H, deviceScaleFactor: 1 },
});
const page = await browser.newPage();
const origin = new URL(siteUrl).origin;
await browser.defaultBrowserContext().overridePermissions(origin, ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']);
const downloads = mkdtempSync(join(tmpdir(), 'vts-demo-dl-'));
const cdp = await page.createCDPSession();
await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });

await page.goto(siteUrl, { waitUntil: 'networkidle0' });
await page.waitForSelector('#prompt');
await page.bringToFront();

// Larger text for a video, a visible cursor, and a caption bar. None of it changes the app.
await page.addStyleTag({
  content: `
    /* 100%: the preview, the Problems list and the editor all fit above the caption strip in 1080p. */
    html { zoom: 1; scroll-padding-bottom: 130px; scroll-padding-top: 16px; }
    body { padding-bottom: 140px; }
    #demo-cursor { position: fixed; z-index: 99999; width: 22px; height: 22px; border-radius: 50%;
      background: rgba(255,255,255,0.9); border: 3px solid #39ff14; pointer-events: none;
      transform: translate(-50%, -50%); transition: left 650ms ease-in-out, top 650ms ease-in-out; left: 50%; top: 40%; }
    #demo-cursor.click { background: #39ff14; }
    /* A strip of its own along the bottom, so it never covers the part being talked about. */
    #demo-caption { position: fixed; z-index: 99998; left: 0; right: 0; bottom: 0; height: 104px; box-sizing: border-box;
      display: flex; align-items: center; justify-content: center; padding: 0 12%; background: #000; color: #fff;
      border-top: 2px solid #39ff14; font: 600 27px/1.35 system-ui, sans-serif; text-align: center; opacity: 0; transition: opacity 300ms; }
    #demo-caption.on { opacity: 1; }
    #demo-card { position: fixed; inset: 0; z-index: 99997; display: flex; flex-direction: column; align-items: center;
      justify-content: center; background: #0b0b12; color: #fff; font-family: system-ui, sans-serif; transition: opacity 500ms; }
    #demo-card h1 { font-size: 88px; margin: 0; letter-spacing: -1px; }
    #demo-card p { font-size: 36px; margin: 18px 0 0; color: #39ff14; }
    #demo-card small { font-size: 26px; margin-top: 28px; color: #bbb; }
    .demo-highlight { outline: 4px solid #39ff14 !important; outline-offset: 6px; border-radius: 8px; transition: outline-color 200ms; }
  `,
});
await page.evaluate(() => {
  const cursor = document.createElement('div');
  cursor.id = 'demo-cursor';
  document.body.append(cursor);
  const caption = document.createElement('div');
  caption.id = 'demo-caption';
  document.body.append(caption);
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function say(text, ms = 3500) {
  if (!captions) return sleep(ms);
  await page.evaluate((t) => {
    const c = document.getElementById('demo-caption');
    c.textContent = t;
    c.classList.add('on');
  }, text);
  await sleep(ms);
}
async function quiet() {
  await page.evaluate(() => document.getElementById('demo-caption').classList.remove('on'));
  await sleep(300);
}

async function card(title, subtitle, small, ms) {
  await page.evaluate(
    (t, s, sm) => {
      const d = document.createElement('div');
      d.id = 'demo-card';
      d.innerHTML = `<h1></h1><p></p><small></small>`;
      d.querySelector('h1').textContent = t;
      d.querySelector('p').textContent = s;
      d.querySelector('small').textContent = sm;
      document.body.append(d);
    },
    title,
    subtitle,
    small,
  );
  await sleep(ms);
  await page.evaluate(() => {
    const d = document.getElementById('demo-card');
    d.style.opacity = '0';
    setTimeout(() => d.remove(), 600);
  });
  await sleep(700);
}

/** Move the visible cursor to an element, then (optionally) click it. */
async function point(selectorOrHandle, { click = false, highlight = 0 } = {}) {
  const el = typeof selectorOrHandle === 'string' ? await page.waitForSelector(selectorOrHandle) : selectorOrHandle;
  // Scroll only as far as needed, smoothly, keeping clear of the caption strip.
  await el.evaluate((n) => n.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  await sleep(450);
  const box = await el.boundingBox();
  // boundingBox is in CSS pixels of the zoomed page; the fixed cursor lives in the same space.
  const zoom = await page.evaluate(() => Number.parseFloat(getComputedStyle(document.documentElement).zoom) || 1);
  await page.evaluate(
    (x, y) => {
      const c = document.getElementById('demo-cursor');
      c.style.left = `${x}px`;
      c.style.top = `${y}px`;
    },
    (box.x + box.width / 2) / zoom,
    (box.y + box.height / 2) / zoom,
  );
  await sleep(750);
  if (highlight > 0) {
    await el.evaluate((n) => n.classList.add('demo-highlight'));
    await sleep(highlight);
    await el.evaluate((n) => n.classList.remove('demo-highlight'));
  }
  if (click) {
    await page.evaluate(() => document.getElementById('demo-cursor').classList.add('click'));
    await el.click();
    await sleep(180);
    await page.evaluate(() => document.getElementById('demo-cursor').classList.remove('click'));
  }
  return el;
}

const buttonNamed = async (name) =>
  (
    await page.waitForFunction(
      (n) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === n && !b.disabled),
      { timeout: 20000 },
      name,
    )
  ).asElement();

const waitReady = () =>
  page.waitForFunction(() => /^Ready:/.test(document.querySelector('[role=status]')?.textContent ?? ''), { timeout: 30000 });

async function setEditor(text) {
  await page.evaluate((v) => {
    const el = document.querySelector('textarea.editor');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, text);
}

// ─── The take ─────────────────────────────────────────────────────────────────
const raw = join(out, 'studio-demo.webm');
const recorder = await page.screencast({ path: raw });
const started = Date.now();
const mark = (label) => console.log(`  ${((Date.now() - started) / 1000).toFixed(1).padStart(5)}s  ${label}`);

try {
  mark('title');
  await card('Vibe-to-SWF', 'Flash authoring, resurrected.', 'A sentence in, a real SWF file out. No Flash tools, no ActionScript.', 4500);

  mark('example A: rain');
  await say('Ruffle brought Flash playback back. This brings back authoring.', 3000);
  await point(await buttonNamed('Neon digital rain'), { click: true });
  await waitReady();
  await say('A Scene Spec (small JSON) is compiled in the browser into SWF bytes and played in Ruffle.', 4500);
  await point('textarea.editor', { highlight: 2200 });
  await say('The model only ever writes this JSON. Every coordinate is computed by a deterministic compiler.', 4500);
  await point('.build-info', { highlight: 2500 });
  await say('Same spec, same bytes, every time: the SHA-256 is shown for each build.', 3500);

  mark('export');
  await point(await buttonNamed('Export SWF'), { click: true });
  await say('Export downloads exactly the bytes being previewed: a real SWF 6 file, no ActionScript.', 4000);

  mark('example B: rings');
  await point(await buttonNamed('Concentric rings'), { click: true });
  await waitReady();
  await say('Three rings, rotating and pulsing at different speeds. Same pipeline, same guarantees.', 5000);

  mark('demo C: diagnostics');
  const spec = await page.$eval('textarea.editor', (el) => el.value);
  // Line up the right column so the preview and the Problems list are both in view.
  await page.evaluate(() => {
    const card = document.querySelector('[data-testid=preview]').closest('section');
    window.scrollTo({ top: card.getBoundingClientRect().top + window.scrollY - 12, behavior: 'smooth' });
  });
  await sleep(700);
  await point('textarea.editor');
  await setEditor(spec.replace('"frameCount": 90', '"frameCount": 0').replace('"frameCount": 60', '"frameCount": 0'));
  await say('Now break it: frameCount set to 0.', 2500);
  await point(await buttonNamed('Compile spec'), { click: true });
  await page.waitForSelector('button.problem', { timeout: 15000 });
  await say('Invalid input is not just rejected: each problem names the exact field with a JSON Pointer, and what it must be.', 4500);
  await point('button.problem', { click: true });
  await say('Selecting the problem jumps to the value. "Copy fix request" sends these same diagnostics back to whichever model wrote the spec.', 5000);
  await setEditor(spec);
  await point(await buttonNamed('Compile spec'), { click: true });
  await waitReady();

  mark('prompt kit');
  await point('#prompt', { click: true });
  await page.type('#prompt', 'two neon stick figures dancing in a disco', { delay: 45 });
  await say('No model key needed: copy a prompt kit built from the validator\'s own rules, for any AI assistant.', 4000);
  await point(await buttonNamed('Copy prompt kit'), { click: true });
  await sleep(1200);

  if (reply !== null) {
    mark('pasted reply');
    await say(`This reply came from ${assistant}. Paste it in, prose and code fences included.`, 3500);
    await setEditor(reply);
    await point('textarea.editor', { highlight: 1500 });
    await point(await buttonNamed('Compile spec'), { click: true });
    // Either it compiles, or its problems are listed: both are honest outcomes, show whichever happened.
    await page.waitForFunction(
      () => /^Ready:/.test(document.querySelector('[role=status]')?.textContent ?? '') || document.querySelector('button.problem') !== null,
      { timeout: 30000 },
    );
    const ok = await page.evaluate(() => document.querySelector('button.problem') === null);
    await say(
      ok
        ? 'The JSON is extracted, validated and compiled. That is the assistant’s scene, as a real SWF.'
        : 'The assistant got something wrong. "Copy fix request" sends these exact diagnostics back to it.',
      5500,
    );
  } else {
    console.log('  (no demo/reply.txt: the pasted-reply segment is skipped)');
  }

  mark('end card');
  await quiet();
  await card('Vibe-to-SWF', targetUrl ?? 'Live demo URL here', 'Built with Kiro: specs, steering, hooks and an MCP server. MIT licensed.', 5000);
} finally {
  await recorder.stop();
  mark('stopped');
  await browser.close();
  if (server !== null) await server.close();
}

// ─── Convert for any editor: H.264 MP4, 30 fps, 1920x1080 ─────────────────────
const mp4 = join(out, 'studio-demo.mp4');
execFileSync(
  'ffmpeg',
  ['-y', '-loglevel', 'error', '-i', raw, '-vf', `fps=30,scale=${W}:${H}:flags=lanczos,format=yuv420p`, '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-movflags', '+faststart', mp4],
  { stdio: 'inherit' },
);
const seconds = Number(
  execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mp4]).toString().trim(),
);
const swf = readdirSync(downloads).find((f) => f.endsWith('.swf'));
rmSync(downloads, { recursive: true, force: true });
console.log(`\nWrote ${mp4} (${seconds.toFixed(1)} s)${swf ? `; the take also exported ${swf}` : ''}`);
