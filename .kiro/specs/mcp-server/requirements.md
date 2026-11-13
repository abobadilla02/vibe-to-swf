# mcp-server — Requirements

**Version:** 0.2.0
**Status:** Draft 2026-11-01. Supersedes the 0.1.0 stub.

## 0. Scope

`packages/mcp-server` (`@vts/mcp-server`) is a local MCP server, started over stdio, that lets a
Kiro agent (or any MCP client) check and compile Scene Specs and inspect SWF files without
leaving the editor. It is a developer tool. It is never deployed, and it never calls AWS or an LLM.

Out of scope: `render_frame` (needs a headless Ruffle; stretch), HTTP transport, authentication
(stdio is a local process owned by the user), writing files.

## 1. Tools

- **REQ-MCP-001** The server SHALL expose exactly four tools: `validate_scene`, `compile_scene`,
  `inspect_swf`, `diff_swf`.
- **REQ-MCP-002** `validate_scene` SHALL take a Scene Spec as a JSON value or JSON text and return
  `{ valid, diagnostics }`, where each diagnostic keeps its severity, code, JSON Pointer path and
  message exactly as `validateSceneSpec` produces them (the message carries the repair hint).
- **REQ-MCP-003** `compile_scene` SHALL take a Scene Spec and `format` (`fws` default, or `cws`) and
  return `{ ok, hash, manifest, diagnostics, swfBase64 }`. On any error diagnostic, `ok` is false,
  `swfBase64` and `hash` are absent, and the diagnostics explain why.
- **REQ-MCP-004** `inspect_swf` SHALL take base64 SWF bytes and return the oracle's verdict:
  `{ ok, errors, structure }` with a tag summary. Malformed input SHALL produce `ok: false` with
  errors, never an exception.
- **REQ-MCP-005** `diff_swf` SHALL take two base64 SWF files and return whether they are
  byte-identical, plus the header differences and the tags that were added, removed or changed
  (by position and type), each side's oracle verdict, and both hashes.
- **REQ-MCP-006** All four tools SHALL be read-only and side-effect free; each SHALL declare
  `readOnlyHint: true`.

## 2. Fidelity

- **REQ-MCP-010** `validate_scene` and `compile_scene` SHALL call the same `@vts/scene` functions
  the Lambda and the Studio call. No validation or compile logic lives in this package.
- **REQ-MCP-011** `compile_scene` SHALL return, for the same spec and format, bytes whose SHA-256
  equals the hash `@vts/scene` `compile()` returns directly (and the golden hash for the demos).
- **REQ-MCP-012** Every successful `compile_scene` result SHALL be passed through the oracle
  before it is returned, and an oracle failure SHALL be reported as an error diagnostic rather than
  returning the file.

## 3. Robustness and limits

- **REQ-MCP-020** Bad input (invalid JSON text, wrong types, bad base64, empty input) SHALL produce
  a tool result with `isError: true` and a plain-language message. The server SHALL NOT crash or
  write to stdout anything other than protocol messages.
- **REQ-MCP-021** Inputs SHALL be bounded: Scene Spec text at most 256 KiB, each SWF at most
  8 MiB decoded. Over the limit is a REQ-MCP-020 error.
- **REQ-MCP-022** Output SHALL be bounded: if a compiled file's base64 would exceed 8 MiB the
  result SHALL omit `swfBase64` and say so (the hash and manifest are still returned).
- **REQ-MCP-023** Logs SHALL go to stderr only.

## 4. Packaging

- **REQ-MCP-030** The package SHALL run with `node packages/mcp-server/dist/bin.js`, and a
  workspace `.kiro/settings/mcp.json` entry SHALL register it for Kiro.
- **REQ-MCP-031** `@modelcontextprotocol/sdk` and `zod` SHALL be pinned to exact versions.
- **REQ-MCP-032** `@vts/swf-oracle` is a runtime dependency of this package only because the tool
  is a local developer aid. `tech.md` SHALL record that exception; it must stay out of the Lambda
  and browser bundles.

## 5. Properties

- **PROP-MCP-001** For any spec in the demo set and any format, `compile_scene.hash` equals
  `compile().hash` and the decoded `swfBase64` hashes to it.
- **PROP-MCP-002** For any byte string (including random bytes), `inspect_swf` returns without
  throwing, and `diff_swf(x, x)` reports identical.
- **PROP-MCP-003** For any JSON-serializable value, `validate_scene` returns without throwing, and
  `valid` is true exactly when there are no error diagnostics.
