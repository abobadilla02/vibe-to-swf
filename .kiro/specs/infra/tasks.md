# infra — Implementation Tasks

**Version:** 0.2.0
**Status:** Tasks 1-5 done 2026-11-01 (44 stack tests, real bundle verified, preflight run against
the real account). Task 6 is the owner's. Nothing here deploys; see REQ-INF-043.

## Task 1: Studio reads runtime config  (REQ-INF-021, REQ-STU-015)

`config.json` fetched before first render, with fallback to build-time values. Pure loader,
unit-tested. The browser e2e switches to this path, so the production mechanism is the one tested.

## Task 2: Pure helpers  (REQ-INF-007, PROP-INF-001)

`bedrockResources()` and `readSettings()` with property tests.

## Task 3: The stack  (REQ-INF-001..008, 010..012, 020..024, 030..033)

`VibeToSwfStack`, `bin/app.ts`, `cdk.json`. Template assertions for every requirement above,
including both Function URL permission statements, no public bucket, no wildcard action, the
key never in plain text, determinism (PROP-INF-002..004).

## Task 4: Real synth and bundle check  (PROP-INF-005)

Run `cdk synth` with real esbuild bundling and load the produced artifact from a directory with
no `node_modules`.

## Task 5: Preflight  (REQ-INF-040, 041)

Read-only script, wired into `npm run deploy`. Run it against the real account and record what it
reports.

## Task 6: Owner steps  (not run by the agent)

1. Upgrade the account to a Paid plan; submit the Anthropic use-case form.
2. `npm run doctor -w services/generate` until it passes.
3. `cdk bootstrap` in the deploy region.
4. `npm run build && npm run build -w apps/studio`.
5. `npm run deploy -w infra/cdk -- -c alertEmail=you@example.com`.
6. Open the `SiteUrl` output; run one generation; confirm the "identical bytes" badge.
7. `npm run smoke -w services/generate -- "<prompt>"` for the first live model call.
