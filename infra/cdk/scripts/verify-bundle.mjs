// PROP-INF-005: the synthesized Lambda bundle is self-contained.
// Copies cdk.out/asset.*/index.js into an empty temp dir (no node_modules, no repo) and
// calls the handler: OPTIONS must give 204, a POST without a key must give 401.
// No AWS call is made: both paths return before the model is reached.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const out = path.resolve(import.meta.dirname, '..', 'cdk.out');
if (!fs.existsSync(out)) {
  console.error('No cdk.out. Run:  npm run synth -w infra/cdk');
  process.exit(2);
}
const bundles = fs
  .readdirSync(out)
  .filter((d) => d.startsWith('asset.') && fs.existsSync(path.join(out, d, 'index.js')))
  // Other assets (e.g. the auto-delete custom resource) also have an index.js.
  .filter((d) => fs.readFileSync(path.join(out, d, 'index.js'), 'utf8').includes('ALLOWED_ORIGIN'));
if (bundles.length !== 1) {
  console.error(`Expected exactly one Lambda bundle in cdk.out, found ${bundles.length}. Run: npm run clean -w infra/cdk, then synth.`);
  process.exit(2);
}
const src = path.join(out, bundles[0], 'index.js');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vts-bundle-'));
let failed = false;
try {
  const dest = path.join(dir, 'index.cjs');
  fs.copyFileSync(src, dest);
  const kb = (fs.statSync(dest).size / 1024).toFixed(1);
  process.env.API_KEY = 'k'.repeat(40);
  process.env.ALLOWED_ORIGIN = 'https://example.cloudfront.net';
  const { handler } = createRequire(dest)(dest);
  const ev = (method, headers = {}) => ({
    rawPath: '/generate',
    headers,
    body: '{}',
    requestContext: { http: { method, path: '/generate' } },
  });
  const check = async (name, event, want) => {
    const r = await handler(event);
    const ok = r.statusCode === want;
    if (!ok) failed = true;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${r.statusCode} (want ${want})`);
  };
  console.log(`bundle ${kb} KB, loaded from an empty directory`);
  await check('OPTIONS preflight', ev('OPTIONS', { origin: 'https://example.cloudfront.net' }), 204);
  await check('POST without key', ev('POST', { 'content-type': 'application/json' }), 401);
  await check('POST wrong key', ev('POST', { 'x-api-key': 'nope' }), 401);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
