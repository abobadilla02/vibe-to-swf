/**
 * Worked example Scene Specs.
 *
 * They are used three ways, so they live in the package rather than in tests:
 *  - golden-hash regression tests (compile.test.ts)
 *  - few-shot examples in the LLM system prompt (services/generate)
 *  - the Studio's offline "Example A / Example B" buttons
 */

import type { GridParams, LayerSpec, SceneSpec } from './schema/types.js';

/** MVP Demo A: pulsing neon green digital rain over 60 frames. */
export const DEMO_A: SceneSpec = {
  version: '1.0',
  seed: 2026,
  canvas: { width: 550, height: 400 },
  background: '#101018', // dark stage, stored in the file so every player shows it
  frameRate: 24,
  frameCount: 60,
  layers: [
    {
      id: 'rain-streams',
      generator: 'particle-stream',
      params: {
        count: 40,
        originX: 275,
        originY: 0,
        spread: 550,
        spreadY: 400, // each streak starts on its own row, so it reads as rain
        speedY: 6.667, // 400pt over 60 frames, so the loop is seamless
        stagger: 0,
      },
      shape: { type: 'rect', width: 3, height: 18, fill: '#39ff14' },
    },
    {
      id: 'rain-glow',
      generator: 'grid',
      params: {
        cols: 11,
        rows: 1,
        spacingX: 50,
        spacingY: 0,
        offsetX: 10,
        offsetY: 0,
        animate: { property: 'opacity', from: 0.2, to: 1, easing: 'pulse', cycle: true },
      },
      shape: { type: 'rect', width: 2, height: 400, fill: '#39ff1440' },
    },
  ],
};

const ringLayer = (
  id: string,
  outerRadius: number,
  innerRadius: number,
  sweep: number,
  fill: string,
  rotateTo: number,
  pulseCycles: number,
): LayerSpec => {
  const params: GridParams = {
    cols: 1,
    rows: 1,
    spacingX: 0,
    spacingY: 0,
    offsetX: 275, // canvas center: a ring's origin is its center
    offsetY: 200,
    animate: [
      { property: 'rotate', from: 0, to: rotateTo, easing: 'linear', cycle: true },
      { property: 'scale', from: 1, to: 1.1, easing: 'pulse', cycle: true, cycles: pulseCycles },
      { property: 'opacity', from: 0.55, to: 1, easing: 'pulse', cycle: true, cycles: pulseCycles },
    ],
  };
  return {
    id,
    generator: 'grid',
    params,
    shape: { type: 'ring', outerRadius, innerRadius, sweep, startAngle: 0, fill },
  };
};

/**
 * MVP Demo B: three concentric rings that rotate and pulse in different colors.
 * Whole turns only, so every ring returns to its start pose and the loop is seamless.
 */
export const DEMO_B: SceneSpec = {
  version: '1.0',
  seed: 7,
  canvas: { width: 550, height: 400 },
  background: '#101018',
  frameRate: 30,
  frameCount: 90,
  layers: [
    ringLayer('ring-outer', 150, 136, 270, '#00e5ff', 360, 1),
    ringLayer('ring-middle', 105, 93, 300, '#ff2bd6', -360, 2),
    ringLayer('ring-inner', 66, 56, 240, '#ffe600', 720, 3),
  ],
};

export const EXAMPLES = [
  { id: 'demo-a', title: 'Neon digital rain', spec: DEMO_A },
  { id: 'demo-b', title: 'Concentric rings', spec: DEMO_B },
] as const;
