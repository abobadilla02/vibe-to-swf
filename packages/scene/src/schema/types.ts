/**
 * TypeScript types for the Scene Spec — the JSON document emitted by the LLM
 * and consumed by the compile() pipeline.
 */

export interface SceneSpec {
  version: '1.0';
  seed: number;
  canvas: { width: number; height: number }; // points
  frameRate: number;
  frameCount: number;
  layers: LayerSpec[];
}

export type EasingName = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | 'pulse';
export type AnimateProperty =
  | 'opacity'
  | 'scaleX'
  | 'scaleY'
  | 'translateX'
  | 'translateY';

export interface AnimateSpec {
  property: AnimateProperty;
  from: number;
  to: number;
  easing: EasingName;
  cycle?: boolean;
}

export interface GridParams {
  cols: number;
  rows: number;
  spacingX: number;
  spacingY: number;
  offsetX?: number;
  offsetY?: number;
  animate?: AnimateSpec;
}

export interface ParticleStreamParams {
  count: number;
  originX: number;
  originY: number;
  spread: number;
  speedY: number;
  speedX?: number;
  stagger?: number;
}

export interface WaveParams {
  count: number;
  axis: 'x' | 'y';
  amplitude: number;
  frequency: number;
  speed: number;
  baseY: number;
  spacingX: number;
}

export interface ScatterParams {
  count: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  animate?: AnimateSpec;
}

export type GeneratorType = 'grid' | 'particle-stream' | 'wave' | 'scatter';
export type GeneratorParams =
  | GridParams
  | ParticleStreamParams
  | WaveParams
  | ScatterParams;

export interface ShapeSpec {
  type: 'rect';
  width: number;  // points
  height: number; // points
  fill: string;   // "#RRGGBB" or "#RRGGBBAA"
}

export interface LayerSpec {
  id: string;
  generator: GeneratorType;
  params: GeneratorParams;
  shape: ShapeSpec;
}
