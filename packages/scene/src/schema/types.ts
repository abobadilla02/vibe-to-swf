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
  /**
   * Stage colour, "#RRGGBB" (opaque; SWF stage colours have no alpha). Written into the
   * file as SetBackgroundColor so every player shows it. Absent means a white stage.
   */
  background?: string;
  layers: LayerSpec[];
}

export type EasingName = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | 'pulse';
export type AnimateProperty =
  | 'opacity'
  | 'scale' // uniform: sets scaleX and scaleY together
  | 'scaleX'
  | 'scaleY'
  | 'rotate' // degrees, clockwise on screen, about the shape origin
  | 'translateX'
  | 'translateY';

export interface AnimateSpec {
  property: AnimateProperty;
  from: number;
  to: number;
  easing: EasingName;
  /** Repeat seamlessly over the scene (t wraps instead of ending at 1). */
  cycle?: boolean;
  /** With `cycle`, how many times the animation repeats per scene loop. */
  cycles?: number;
}

/** One animation, or several applied together (later entries win per property). */
export type AnimateInput = AnimateSpec | AnimateSpec[];

export interface GridParams {
  cols: number;
  rows: number;
  spacingX: number;
  spacingY: number;
  offsetX?: number;
  offsetY?: number;
  animate?: AnimateInput;
}

export interface ParticleStreamParams {
  count: number;
  originX: number;
  originY: number;
  spread: number;
  /** Random vertical start offset range (points). 0 or absent: all particles start on originY. */
  spreadY?: number;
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
  animate?: AnimateInput;
}

export type GeneratorType = 'grid' | 'particle-stream' | 'wave' | 'scatter';
export type GeneratorParams =
  | GridParams
  | ParticleStreamParams
  | WaveParams
  | ScatterParams;

/**
 * Shapes. The local origin differs by type, and instance x/y positions it:
 *  - rect:  origin is the TOP-LEFT corner
 *  - circle / ring: origin is the CENTER (so rotation and scale pivot there)
 * All lengths are in points. `fill` is "#RRGGBB" or "#RRGGBBAA".
 */
export interface RectShape {
  type: 'rect';
  width: number;
  height: number;
  fill: string;
}

export interface CircleShape {
  type: 'circle';
  radius: number;
  fill: string;
}

export interface RingShape {
  type: 'ring';
  outerRadius: number;
  innerRadius: number; // must be < outerRadius
  /** Start of the arc in degrees (0 = +x axis, increasing clockwise on screen). */
  startAngle?: number;
  /** Arc length in degrees, (0, 360]. Less than 360 leaves a gap, which makes rotation visible. */
  sweep?: number;
  fill: string;
}

export type ShapeSpec = RectShape | CircleShape | RingShape;

export interface LayerSpec {
  id: string;
  generator: GeneratorType;
  params: GeneratorParams;
  shape: ShapeSpec;
}
