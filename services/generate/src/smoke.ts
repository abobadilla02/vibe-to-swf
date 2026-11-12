/**
 * Manual live check against Amazon Bedrock. NOT run by tests or CI.
 *
 *   npm run smoke -w services/generate -- "a calm blue wave of small circles"
 *
 * Uses the AWS credentials in your environment or ~/.aws, and sends the prompt
 * to the configured model (BEDROCK_MODEL_ID, default the Sonnet 5.5 profile).
 * This costs a few cents and sends your prompt to AWS, so run it on purpose.
 */

import { createBedrockClient } from './bedrock.js';
import { readLlmConfig } from './config.js';
import { generateScene } from './generate.js';

const prompt = process.argv.slice(2).join(' ').trim();
if (prompt === '') {
  console.error('Usage: npm run smoke -w services/generate -- "<prompt>"');
  process.exit(2);
}

const config = readLlmConfig(process.env);
console.error(`model=${config.modelId} region=${config.region ?? '(default)'} maxTokens=${config.maxTokens}`);

const started = Date.now();
let result;
try {
  result = await generateScene(prompt, createBedrockClient(config), { maxAttempts: config.maxAttempts });
} catch (e) {
  // Operator-facing: show the provider's own words (the handler never does this for clients).
  const cause = e instanceof Error && e.cause instanceof Error ? e.cause : undefined;
  console.error(`\nThe model call failed: ${e instanceof Error ? e.message : String(e)}`);
  if (cause) console.error(`  ${cause.name}: ${cause.message}`);
  console.error('\nThis is usually account access, not code. Run: npm run doctor -w services/generate');
  process.exit(1);
}

for (const a of result.attempts) {
  console.error(`attempt ${a.attempt}: ${a.ok ? 'ok' : 'rejected'}`);
  for (const d of a.diagnostics) console.error(`  ${d.code} ${d.path} ${d.message}`);
}
console.error(`tokens in=${result.usage.inputTokens} out=${result.usage.outputTokens} time=${Date.now() - started}ms`);

if (result.ok) {
  console.error(`hash=${result.hash} bytes=${result.manifest.byteSize}`);
  console.log(JSON.stringify(result.sceneSpec, null, 2));
} else {
  console.error(`${result.code}: ${result.message}`);
  if (result.lastSceneSpec !== null) console.log(JSON.stringify(result.lastSceneSpec, null, 2));
  process.exitCode = 1;
}
