# mcp-server — Design

**Version:** 0.1.0

## 1. Shape

```
bin.ts      stdio entry: builds the server, connects StdioServerTransport
server.ts   createServer(): registers four tools (zod input schemas, readOnlyHint)
tools.ts    pure functions, no MCP types: validateScene, compileScene, inspectSwf, diffSwf
limits.ts   MAX_SPEC_BYTES, MAX_SWF_BYTES, MAX_OUTPUT_BASE64
```

`tools.ts` is where behaviour lives and is tested directly. `server.ts` only parses input,
calls a tool function, and wraps the result as text content plus `structuredContent`.
Tests also run the server in-process against an SDK client over `InMemoryTransport`, so the
registered schemas and result shapes are tested as a client sees them.

## 2. Decisions

- **SDK 1.x (`@modelcontextprotocol/sdk`)** with `McpServer.registerTool` and zod schemas; stdio only.
- **Input as JSON value or text.** An agent may pass the spec as an object or as a string. Strings
  are parsed with `JSON.parse`; a parse error is reported with its position, not thrown.
- **Errors vs findings.** An invalid spec is a normal answer (`valid: false`), not `isError`.
  `isError` is for input the tool cannot interpret at all (bad base64, oversize, bad JSON).
- **Oracle gate on compile (REQ-MCP-012).** Same independent check the tests use, so an agent never
  receives a file the oracle rejects.
- **diff_swf** compares the oracle structures: header fields, then tags pairwise by index
  (type, payload length, and a SHA-256 of payload bytes via `@vts/scene` `sha256Hex`). Extra tags
  on either side are added or removed. Payload bytes come from the raw uncompressed stream,
  so the tool decodes CWS itself with the oracle's structure offsets.
- **Base64 handling** uses `Buffer`; length is checked from the string before decoding to avoid
  allocating for oversize input. Non-base64 characters are rejected rather than skipped.
- **No `render_frame`.** Needs a headless renderer; recorded as future work.

## 3. Errors

All tool failures return `{ isError: true, content: [{ type: 'text', text }] }` with one sentence
and, where useful, what to do next. Nothing is written to stdout except protocol frames.

## 4. Registration

`.kiro/settings/mcp.json`:

```json
{ "mcpServers": { "vibe-to-swf": { "command": "node", "args": ["packages/mcp-server/dist/bin.js"], "disabled": false } } }
```
