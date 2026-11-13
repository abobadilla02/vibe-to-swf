/** MCP wiring: parse input, call a tool function, wrap the result. No logic of its own. */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { compileScene, diffSwf, inspectSwf, ToolInputError, validateScene } from './tools.js';

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

const sceneInput = z
  .union([z.string(), z.record(z.string(), z.unknown())])
  .describe('A Scene Spec, as a JSON object or as JSON text.');

function ok(result: object): CallToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
    structuredContent: result as Record<string, unknown>,
  };
}

function fail(message: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text: message }] };
}

/** Run a tool; input problems become `isError` results and never escape (REQ-MCP-020). */
function run(fn: () => object): CallToolResult {
  try {
    return ok(fn());
  } catch (e) {
    if (e instanceof ToolInputError) return fail(e.message);
    return fail(`Unexpected error: ${e instanceof Error ? e.message : String(e)}`);
  }
}

export function createServer(): McpServer {
  const server = new McpServer({ name: 'vibe-to-swf', version: '0.1.0' });

  server.registerTool(
    'validate_scene',
    {
      title: 'Validate a Scene Spec',
      description:
        'Check a Scene Spec against the schema and semantic rules. Returns valid plus diagnostics, each with a JSON Pointer path to the field to repair. Does not compile.',
      inputSchema: { scene: sceneInput },
      annotations: READ_ONLY,
    },
    ({ scene }) => run(() => validateScene(scene)),
  );

  server.registerTool(
    'compile_scene',
    {
      title: 'Compile a Scene Spec to SWF',
      description:
        'Compile a Scene Spec to a SWF file with the same deterministic pipeline the Studio and Lambda use. Returns base64 bytes, a SHA-256 hash and a manifest. The file is checked by the independent oracle before it is returned.',
      inputSchema: {
        scene: sceneInput,
        format: z.enum(['fws', 'cws']).default('fws').describe('fws is uncompressed; cws is zlib-compressed.'),
      },
      annotations: READ_ONLY,
    },
    ({ scene, format }) => run(() => compileScene(scene, format)),
  );

  server.registerTool(
    'inspect_swf',
    {
      title: 'Inspect a SWF file',
      description:
        'Parse SWF bytes (base64) with the independent structural validator. Returns whether the file is well formed, any errors, the header, background colour and a tag summary.',
      inputSchema: { swfBase64: z.string().describe('The SWF file, base64-encoded.') },
      annotations: READ_ONLY,
    },
    ({ swfBase64 }) => run(() => inspectSwf(swfBase64)),
  );

  server.registerTool(
    'diff_swf',
    {
      title: 'Compare two SWF files',
      description:
        'Structural diff of two base64 SWF files: identical or not, header fields that differ, and tags added, removed or changed by position.',
      inputSchema: {
        swfBase64A: z.string().describe('The first SWF file, base64-encoded.'),
        swfBase64B: z.string().describe('The second SWF file, base64-encoded.'),
      },
      annotations: READ_ONLY,
    },
    ({ swfBase64A, swfBase64B }) => run(() => diffSwf(swfBase64A, swfBase64B)),
  );

  return server;
}
