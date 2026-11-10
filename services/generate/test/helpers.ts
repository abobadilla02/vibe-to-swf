import type { SceneSpec } from '@vts/scene';
import type { LlmClient, LlmReply, Turn } from '../src/llm.js';

/** A tiny scene that validates and compiles. */
export const TINY_SPEC: SceneSpec = {
  version: '1.0',
  seed: 1,
  canvas: { width: 100, height: 100 },
  frameRate: 12,
  frameCount: 6,
  layers: [
    {
      id: 'dots',
      generator: 'grid',
      params: { cols: 2, rows: 2, spacingX: 20, spacingY: 20, offsetX: 10, offsetY: 10 },
      shape: { type: 'circle', radius: 4, fill: '#ff00aa' },
    },
  ],
};

export const TINY_JSON = JSON.stringify(TINY_SPEC);

export type Scripted = string | (Partial<LlmReply> & { text: string }) | Error;

export interface FakeLlm extends LlmClient {
  /** Deep snapshot of the turns passed on each call, taken at call time. */
  calls: Turn[][];
  systems: string[];
}

/** A model that plays back `script` in order (repeating the last item when exhausted). */
export function scripted(script: readonly Scripted[]): FakeLlm {
  const calls: Turn[][] = [];
  const systems: string[] = [];
  return {
    calls,
    systems,
    async complete(system, turns) {
      calls.push(JSON.parse(JSON.stringify(turns)) as Turn[]);
      systems.push(system);
      const item = script[Math.min(calls.length - 1, script.length - 1)] ?? '';
      if (item instanceof Error) throw item;
      return typeof item === 'string' ? { text: item } : item;
    },
  };
}
