# infra — Requirements

**Version:** 0.1.0
**Status:** Not started — blocked on studio-app completion.

## Scope

`infra/cdk` — CDK v2 TypeScript stack deploying the full application backend.

## Resources

- **Lambda** (Node 26 runtime, `services/generate` handler)
  - Bundled by `NodejsFunction` (esbuild)
  - `@aws-sdk/*` marked as external (pre-installed in Lambda runtime)
  - Workspace package deps (`@vts/scene`, `@vts/swf-core`) bundled into the Lambda artifact
- **API Gateway** (`LambdaRestApi`, proxy mode)
  - `x-api-key` auth header (API Gateway API key or custom Lambda authorizer)
  - CORS enabled (`allowOrigins: Cors.ALL_ORIGINS` for demo)
  - `binaryMediaTypes: ['application/octet-stream']` for raw SWF byte responses
- **Secrets Manager** — stores the shared API key; injected into Lambda env
- **S3 Bucket** (optional v1) — stores generated SWF files by hash
  - CORS configured for browser direct-download
- **CloudFormation Outputs** — API URL, S3 bucket name

## Critical Gotchas (from tech.md research)

- Lambda returning binary SWF bytes: set `isBase64Encoded: true` in the Lambda
  response and `binaryMediaTypes: ['application/octet-stream']` in API Gateway.
  Without both, API Gateway will corrupt binary responses.
- `NodejsFunction` in a monorepo: internal workspace packages must be bundled,
  not listed as externals.
- `cdk bootstrap` must be run before first deploy.
- CDK Construct IDs are immutable — changing them destroys and recreates resources.

## Prerequisite

`studio-app` spec must be complete and the app must be deployable locally
before the infra CDK stack is written.

---

_Detailed requirements, design, and tasks to be written in Phase 4._
