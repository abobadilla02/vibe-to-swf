import * as fs from 'node:fs';
import * as path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { DEMO_A } from '@vts/scene';
import { afterEach, describe, expect, it } from 'vitest';
import { createServer } from '../src/server.js';

const GOLDEN_A_FWS = '419aa34b02db050427d8d83f4ccb90c1dd1129afb9c5b942a45bc080e4456a92';
const clients: Client[] = [];
afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close()));
});

async function connectInMemory(): Promise<Client> {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createServer().connect(b);
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(a);
  clients.push(client);
  return client;
}

describe('as a client sees it (in-process)', () => {
  it('lists exactly the four read-only tools (REQ-MCP-001, 006)', async () => {
    const { tools } = await (await connectInMemory()).listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(['compile_scene', 'diff_swf', 'inspect_swf', 'validate_scene']);
    for (const t of tools) {
      expect(t.annotations?.readOnlyHint).toBe(true);
      expect(t.description?.length).toBeGreaterThan(20);
    }
  });

  it('validates, compiles and inspects through the protocol', async () => {
    const c = await connectInMemory();

    const v = await c.callTool({ name: 'validate_scene', arguments: { scene: DEMO_A } });
    expect(v.isError).toBeFalsy();
    expect(v.structuredContent).toEqual({ valid: true, diagnostics: [] });

    const comp = await c.callTool({ name: 'compile_scene', arguments: { scene: JSON.stringify(DEMO_A) } });
    const out = comp.structuredContent as { ok: boolean; hash: string; swfBase64: string };
    expect(out.ok).toBe(true);
    expect(out.hash).toBe(GOLDEN_A_FWS);

    const ins = await c.callTool({ name: 'inspect_swf', arguments: { swfBase64: out.swfBase64 } });
    expect((ins.structuredContent as { ok: boolean }).ok).toBe(true);

    const diff = await c.callTool({ name: 'diff_swf', arguments: { swfBase64A: out.swfBase64, swfBase64B: out.swfBase64 } });
    expect((diff.structuredContent as { identical: boolean }).identical).toBe(true);
  });

  it('defaults to fws and honours cws', async () => {
    const c = await connectInMemory();
    const r = await c.callTool({ name: 'compile_scene', arguments: { scene: DEMO_A, format: 'cws' } });
    const out = r.structuredContent as { swfBase64: string };
    expect(Buffer.from(out.swfBase64, 'base64').subarray(0, 3).toString('latin1')).toBe('CWS');
  });

  it('returns isError for unreadable input and keeps working afterwards (REQ-MCP-020)', async () => {
    const c = await connectInMemory();
    const bad = await c.callTool({ name: 'inspect_swf', arguments: { swfBase64: '%%%' } });
    expect(bad.isError).toBe(true);
    expect(JSON.stringify(bad.content)).toContain('base64');

    const badJson = await c.callTool({ name: 'validate_scene', arguments: { scene: '{nope' } });
    expect(badJson.isError).toBe(true);

    const fine = await c.callTool({ name: 'validate_scene', arguments: { scene: DEMO_A } });
    expect(fine.isError).toBeFalsy();
  });

  it('rejects arguments of the wrong type', async () => {
    const c = await connectInMemory();
    const r = await c.callTool({ name: 'inspect_swf', arguments: { swfBase64: 42 } }).catch((e: unknown) => e);
    const failed = r instanceof Error || (r as { isError?: boolean }).isError === true;
    expect(failed).toBe(true);
  });
});

describe('over real stdio (REQ-MCP-023, 030)', () => {
  const bin = path.resolve(import.meta.dirname, '..', 'dist', 'bin.js');

  it('starts from dist/bin.js, handshakes and answers a call', async () => {
    expect(fs.existsSync(bin), 'run `npm run build` first: dist/bin.js is missing').toBe(true);
    const transport = new StdioClientTransport({ command: process.execPath, args: [bin], stderr: 'pipe' });
    const client = new Client({ name: 'stdio-test', version: '0' });
    clients.push(client);
    let stderr = '';
    await client.connect(transport);
    transport.stderr?.on('data', (d: Buffer) => (stderr += d.toString()));

    const r = await client.callTool({ name: 'compile_scene', arguments: { scene: DEMO_A } });
    // If anything but protocol frames had reached stdout, the client could not have parsed this.
    expect((r.structuredContent as { hash: string }).hash).toBe(GOLDEN_A_FWS);
    expect(stderr).not.toContain('Error');
  });
});
