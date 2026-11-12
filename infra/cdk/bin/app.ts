import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { App } from 'aws-cdk-lib';
import { readSettings, SettingsError } from '../lib/settings.js';
import { VibeToSwfStack } from '../lib/stack.js';

// dist/bin/app.js -> repository root
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

const app = new App();

let settings;
try {
  // ALERT_EMAIL lets `npm run deploy` pick it up without a -c flag.
  settings = readSettings((key) => app.node.tryGetContext(key) ?? (key === 'alertEmail' ? process.env.ALERT_EMAIL : undefined));
} catch (e) {
  if (e instanceof SettingsError) {
    console.error(e.message);
    process.exit(2);
  }
  throw e;
}

const { CDK_DEFAULT_ACCOUNT: account, CDK_DEFAULT_REGION: region } = process.env;

new VibeToSwfStack(app, 'VibeToSwf', {
  settings,
  repoRoot,
  description: 'Vibe-to-SWF: Studio site and generate API',
  // Environment-agnostic unless the CLI resolved an account and region.
  ...(account && region ? { env: { account, region } } : {}),
});
