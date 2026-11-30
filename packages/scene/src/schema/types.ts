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

export type GeneratorType = 'grid' | 'particle-stream' | 'wave' | 'scatter' | 'track';
export type GeneratorParams =
  | GridParams
  | ParticleStreamParams
  | WaveParams
  | ScatterParams
  | TrackParams;

// ─── Keyframe tracks (generator "track") ─────────────────────────────────────

/** Easings allowed between keyframes. `pulse` has no meaning between two different values. */
export type TrackEasingName = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut';

/** The properties an element can have a track for. */
export type TrackProperty = 'x' | 'y' | 'rotate' | 'scale' | 'scaleX' | 'scaleY' | 'opacity';

export interface Keyframe {
  /** Integer frame in 0..frameCount-1. Strictly increasing within a track. */
  frame: number;
  value: number;
  /** How to move from this keyframe's value to the next one's. Default linear. */
  easing?: TrackEasingName;
}

export type Track = Keyframe[];

export interface ParentRef {
  /** Id of an EARLIER `track` layer. */
  layer: string;
  /** Element index within that layer. Default 0. */
  element?: number;
}

export interface TrackElement {
  x?: Track;
  y?: Track;
  rotate?: Track;
  /** Uniform scale: sets both axes. Not allowed together with scaleX / scaleY. */
  scale?: Track;
  scaleX?: Track;
  scaleY?: Track;
  opacity?: Track;
  parent?: ParentRef;
  /** Where in the parent's local space this element's origin sits. Default 0, 0. */
  attach?: { x?: number; y?: number };
}

export interface TrackParams {
  elements: TrackElement[];
}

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

/**
 * A stroked line from the shape origin (0, 0) to (x2, y2). The origin is the START point,
 * so rotation and scale pivot at a joint. Strokes have a colour, not a fill.
 */
export interface LineShape {
  type: 'line';
  x2: number;
  y2: number;
  /** Stroke width in points. */
  width: number;
  /** "#RRGGBB" or "#RRGGBBAA". */
  stroke: string;
}

/** Shapes that have a `fill`. */
export type FilledShape = RectShape | CircleShape | RingShape;

export type ShapeSpec = FilledShape | LineShape;

/** The colour of a shape, whichever way it is painted: `fill`, or `stroke` for a line. */
export function shapeColor(shape: ShapeSpec): string {
  return shape.type === 'line' ? shape.stroke : shape.fill;
}

export interface LayerSpec {
  id: string;
  generator: GeneratorType;
  params: GeneratorParams;
  shape: ShapeSpec;
}
