# mcp-server — Implementation Tasks

**Version:** 0.1.0
**Status:** Tasks 1-3 done 2026-11-01 (30 tests). Task 4: tech.md note and README done; the
`.kiro/settings/mcp.json` entry was created by the owner and verified from Kiro on 2026-11-01
(validate, compile and inspect called through it; diff not yet).

## Task 1: Package and limits  (REQ-MCP-021, 030, 031)

`package.json` with pinned SDK and zod, tsconfig references, root references, `limits.ts`.

## Task 2: Tool functions  (REQ-MCP-002..005, 010..012, 020, 022)

`tools.ts`, pure. Unit tests, including PROP-MCP-001..003 as property tests.

## Task 3: Server and stdio entry  (REQ-MCP-001, 006, 020, 023)

`server.ts`, `bin.ts`. In-process client test over `InMemoryTransport`; a spawn test that starts
`dist/bin.js`, completes the handshake and checks that stdout carries only protocol frames.

## Task 4: Registration and docs  (REQ-MCP-030, 032)

`.kiro/settings/mcp.json`, `tech.md` exception note, README section, KIRO_USAGE entry.
