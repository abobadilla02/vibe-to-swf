# mcp-server — Requirements

**Version:** 0.1.0
**Status:** Not started — stretch goal after core MVP is complete.

## Scope

`packages/mcp-server` — MCP tools exposing the compile pipeline to Kiro agents
and other MCP clients.

## Proposed Tools

| Tool | Input | Output | Notes |
|------|-------|--------|-------|
| `validate_scene` | Scene Spec JSON | `{ valid: bool, diagnostics: Diagnostic[] }` | Validates schema; returns JSON Pointer paths |
| `compile_scene` | Scene Spec JSON + options | `{ swfBase64: string, diagnostics, manifest, hash }` | Full pipeline; returns base64-encoded SWF |
| `inspect_swf` | base64 SWF bytes | `{ tags: SwfTagSummary[], structure: SwfStructure }` | Uses swf-oracle; returns tag tree as JSON |
| `diff_swf` | base64 SWF A, base64 SWF B | `{ added, removed, changed }` structural diff | For debugging spec changes |
| `render_frame` *(stretch)* | base64 SWF + frame number | base64 PNG | Headless Ruffle/WASM render for vision-model loop |

## Design Notes

- The core is thin: each tool calls `@vts/scene` (which calls `@vts/swf-core`)
  — no logic lives in the MCP server itself.
- `compile_scene` and `validate_scene` must run identically to the Lambda handler
  (same `compile()` function) — no divergence between MCP and Lambda paths.
- `render_frame` requires a headless browser or WASM Ruffle with canvas output;
  this is a stretch goal.

## Prerequisite

scene-pipeline spec must be complete. MCP server is the last package built.

---

_Detailed requirements, design, and tasks to be written in Phase 5._
