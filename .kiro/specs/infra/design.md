# infra — Design

**Version:** 0.2.0
**Status:** Draft for review

## 1. Architecture

```
 visitor ──HTTPS──▶ CloudFront ──OAC──▶ S3 (private)
    │                  │                  index.html, assets/*, ruffle/*, config.json
    │                  └─ managed security-headers policy
    │
    └─ POST {generateUrl}/generate  (x-api-key) ──▶ Lambda Function URL
                                                        │
                                                   Lambda (arm64, nodejs24.x)
                                                        │  bedrock:InvokeModel
                                                        ▼
                                                   Amazon Bedrock (Converse)

 Secrets Manager ──(dynamic reference, resolved by CloudFormation)──▶ Lambda env API_KEY
                                                                  └─▶ config.json apiKey
 AWS Budgets + CloudWatch alarm ──▶ SNS ──▶ email
```

One stack, no cross-stack references, no custom domain (the default `*.cloudfront.net`
HTTPS URL is the public URL).

## 2. Why the site reads its config at runtime

The Function URL is created by the stack, so it is unknown until deploy. Baking it into the
build would need: deploy backend, read the URL, rebuild the Studio, deploy the site, a
two-step process that is easy to get wrong. Instead the Studio fetches `./config.json` at
startup. CDK writes that file with `Source.jsonData(...)` using the stack's own values, and
falls back to `VITE_*` values for local development. There is no dependency cycle: the
distribution does not reference the function, the function's `ALLOWED_ORIGIN` references the
distribution, and `config.json` references the function URL.

## 3. Resources

| Construct | Notes |
|-----------|-------|
| `Secret` ApiKey | `generateSecretString`, 40 chars, no punctuation |
| `NodejsFunction` Generate | CJS bundle, arm64, 1024 MB, 150 s, esbuild minify, no externals |
| `FunctionUrl` | `NONE` auth; CDK 2.276 adds both required permission statements, asserted by a test |
| `PolicyStatement` Bedrock | built by `bedrockResources(modelId)` (pure, unit-tested) |
| `LogGroup` | 14 days, destroyed with the stack |
| `Bucket` Site | private, SSL enforced, `DESTROY` + auto-delete |
| `Distribution` | S3 origin with OAC, redirect to HTTPS (no TLS minimum on the default certificate), HTTP/2 and 3, `PriceClass_100` |
| `BucketDeployment` x3 | assets (immutable), wasm (explicit content type), shell files (no-cache) |
| `CfnBudget` + `Topic` + `Alarm` | only when `alertEmail` is set |

### Three deployments, because one cannot do all of it

`BucketDeployment` applies one `Cache-Control` and one `Content-Type` to everything it copies.
So: (1) everything except the shell files and `.wasm`, cached for a year, safe because Vite
hashes the file names; (2) `*.wasm` with `application/wasm`, so the browser can stream-compile
Ruffle; (3) `index.html`, `config.json` and `ruffle/ruffle.js`, never cached. None prunes, since
they share a bucket and prune would delete each other's files; old hashed files accumulate,
which costs pennies.

### Bedrock ARNs

`bedrockResources("global.anthropic.claude-sonnet-5-5")` returns
`arn:aws:bedrock:*::foundation-model/anthropic.claude-sonnet-5-5` and
`arn:aws:bedrock:<region>:<account>:inference-profile/global.anthropic.claude-sonnet-5-5`.
A plain id such as `amazon.nova-pro-v1:0` returns only its foundation-model ARN. The region in
the first ARN is `*` because a global profile may route to any region.

## 4. Context values

| Key | Default | Meaning |
|-----|---------|---------|
| `alertEmail` | none | recipient for budget and invocation alerts (warning when absent) |
| `monthlyBudgetUsd` | 25 | budget limit |
| `invocationAlarmPerHour` | 120 | alarm threshold |
| `bedrockModelId` | `global.anthropic.claude-sonnet-5-5` | model or inference profile id |
| `lambdaRuntime` | `nodejs24.x` | switch to `nodejs26.x` at GA |
| `maxAttempts` / `maxTokens` | 3 / 16000 | passed through to the handler |
| `reservedConcurrency` | unset | only if the account limit allows (this account: it does not) |
| `studioDist` | `apps/studio/dist` | built Studio directory |

Passed with `-c key=value` or in `cdk.json`.

## 5. Cost picture (estimates, to be re-checked on the Bedrock pricing page)

CloudFront, S3 and Lambda for a demo are cents. The model dominates. At the list price quoted
by a secondary source ($2 per million input tokens, $10 per million output), one generation that
needs all three attempts is roughly 7k input and 6k output tokens, under $0.08. The budget alarm
and the 500-character prompt cap are what stop a bad day from becoming an expensive one.

## 6. Files

```
infra/cdk/
├── bin/app.ts             reads context, instantiates the stack
├── lib/
│   ├── stack.ts           VibeToSwfStack
│   ├── bedrock.ts         bedrockResources()  (pure)
│   ├── config.ts          readSettings(context)  (pure, validated)
│   └── site-config.ts     the config.json shape shared with the Studio
├── scripts/
│   ├── preflight.sh       read-only checks
│   └── verify-bundle.mjs  loads the real CDK-produced bundle with no node_modules
├── test/                  template assertions and pure-function tests
├── cdk.json  package.json  tsconfig.json
```

## 7. Risks

| Risk | Mitigation |
|------|------------|
| Never deployed from this repo | template assertions, a real bundle load test, preflight; the first deploy is the owner's, with the Bedrock doctor passing first |
| `BucketDeployment` content types | explicit wasm deployment; verified at first deploy by loading the site |
| Public URL, key visible to visitors | caps in the handler, token limit, alarms, budget |
| Account concurrency limit of 10 | no reservation by default; the account limit is itself a ceiling |
| Advisory in CDK's bundled `minimatch` | dev-time only; recorded in tech.md |
