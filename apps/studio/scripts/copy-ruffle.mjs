// Ruffle cannot be bundled: it fetches its .wasm and chunk files at runtime from
// `publicPath`. Copy the self-hosted build next to the app so those requests
// are same-origin and the version is the one pinned in package.json.
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const source = dirname(require.resolve('@ruffle-rs/ruffle/package.json'));
const target = join(here, '..', 'public', 'ruffle');

if (!existsSync(join(source, 'ruffle.js'))) {
  console.error(`ruffle.js not found in ${source}`);
  process.exit(1);
}
rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
cpSync(source, target, {
  recursive: true,
  // Source maps and docs are not needed at runtime.
  filter: (src) => !/\.map$|README\.md$/.test(src),
});
console.log(`ruffle copied to ${target}`);
