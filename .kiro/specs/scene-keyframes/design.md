# scene-keyframes — Design

**Version:** 0.1.0

## 1. Where it fits

The pipeline is `validate → expand → shape library → IR → quantize → assemble → write`. A layer is
one shape plus one generator that yields instances per frame. The change adds one generator, one
shape and one pass, and leaves the rest alone.

```
validate  (new fields)
expand    (+ generator "track")
compose   (NEW: only when some element has a parent; float space)
shapes    (+ "line" geometry key)
IR → quantize → assemble (+ line DefineShape3) → write
```

Facts from the current code that shape this design:

- `swf-core` already encodes DefineShape3 line styles and the style-change line index, and the oracle
  already reads the line-style bit, so strokes need no new codec work, only emission and a stricter oracle.
- An instance is `{ x, y, scaleX, scaleY, rotation, alpha }`. Every layer is one sprite with one
  PlaceObject2 per element per frame. Composition therefore bakes parent transforms into these
  six numbers, instead of nesting sprites. This keeps the file flat and the writer unchanged.
- Rect origin is its top-left corner, circle and ring origin is the centre. A line's origin is its
  start point, so lines rotate about a joint.

## 2. Schema additions

```ts
LineShape  = { type: 'line'; x2: number; y2: number; width: number; stroke: string }
Keyframe   = { frame: number; value: number; easing?: 'linear'|'easeIn'|'easeOut'|'easeInOut' }
Track      = Keyframe[]
TrackElement = {
  x?: Track; y?: Track; rotate?: Track; scale?: Track; scaleX?: Track; scaleY?: Track; opacity?: Track;
  parent?: { layer: string; element?: number };
  attach?: { x: number; y: number };
}
TrackParams = { elements: TrackElement[] }          // generator "track"
```

`SCENE_VOCABULARY` gains shape `line`, generator `track`, and `trackProperties`; the existing type-level
drift guard is extended, so a missing union member fails the build.

## 3. Track evaluation

`evalTrack(keys, f)`: if `f <= keys[0].frame` return `keys[0].value`; if `f >= last.frame` return
`last.value`; otherwise find the segment with a linear scan (at most 64 keys), compute
`t = (f - f0) / (f1 - f0)`, return `applyEasing(v0, v1, t, easing0)`. Pure, no state (REQ-KEY-014).

An element at frame `f` is built from its seven tracks and the defaults, giving a local instance.
`scale` sets both axes before `scaleX`/`scaleY` are read; the validator forbids mixing them.

## 4. The compose pass

For each layer in order, for each element with a parent, with the parent's world transform
`P = {x, y, rot, s, a}` at frame `f` (already composed, because parents come earlier):

```
θ = P.rot (radians)
attachWorld = P.pos + P.s · R(θ) · (attach.x, attach.y)
childOffset = P.s · R(θ) · (local.x, local.y)         // own x/y tracks, in the parent's space
child.x = attachWorld.x + childOffset.x
child.y = attachWorld.y + childOffset.y
child.rotation = P.rot + local.rotation
child.scaleX = P.s · local.scaleX ; child.scaleY = P.s · local.scaleY
child.alpha = P.alpha · local.alpha
```

R is the clockwise-on-screen rotation used by `instanceMatrix`. Because a parent has uniform scale
(REQ-KEY-023), the composed child needs no shear, so the six-number instance still describes it exactly.
World transforms are kept in a per-frame array per layer so a chain of eight costs eight lookups.

The pass is skipped when nothing has a parent, so existing specs are not touched (REQ-KEY-050).

## 5. Line emission

Shape-library key: `line:${x2}:${y2}:${width}:${colorKey}`. In `assemble`:

```
lineStyles = [{ width: max(1, ptToTwips(width)), color: rgba }]
records    = [ styleChange{ moveTo: (0,0), lineStyle: 1 }, straightEdge{dx, dy}, end ]
bounds     = [min(0,x2) - w/2, max(0,x2) + w/2] × [min(0,y2) - w/2, max(0,y2) + w/2]   // twips, rounded outward
```

`dx`, `dy` come from the rounded endpoint (absolute twips, then delta), as in `contoursToRecords`.
The length cap keeps the delta inside the 17-bit edge limit already guarded by the encoder.

Stroke behaviour to verify in Ruffle (not assumed): the line style in DefineShape3 has no cap or join
fields, so caps and joins are the player default; strokes scale with the instance scale; very thin
strokes may render as hairlines. The e2e measures pixels for DEMO_C instead of trusting this.

## 6. Oracle

The oracle's DefineShape3 walker gains: read each line style as width (UI16) + RGBA (4 bytes), check
the count byte, and check that every style-change `lineStyle` index is within `1..count`. It does not
import anything from `swf-core` (PROP-KEY-004 is a differential check).

## 7. DEMO_C: the stick figure

Layers in order (each a `track` layer with one element unless noted; positions are joints):

```
torso     line  down 40       tracks: x (walk), y (bob)
head      circle r=9          parent torso, attach (0, -10)
upperArmL line  down 24       parent torso, attach (0, 6),  rotate swings
foreArmL  line  down 22       parent upperArmL, attach (0, 24), rotate bends
upperArmR line  down 24       parent torso, attach (0, 6),  rotate swings (waves)
foreArmR  line  down 22       parent upperArmR, attach (0, 24), rotate bends
legL / legR (upper and lower)  parent torso, attach (0, 40) …
```

That is 12 layers, 32 allowed. Numbers are tuned against a Ruffle screenshot in task 5; the figure
walks in place and waves, with first keyframe equal to last so it loops.

## 8. What changes outside `packages/scene`

- `swf-core`: nothing in the codec; `assemble` (in scene) emits the new shape.
- `swf-oracle`: the line-style walker.
- Studio: a third example button; `config`, worker and clipboard code unchanged.
- Lambda and MCP: rebuilt against the new `@vts/scene`; no source change.
- Docs: `swf-format-notes.md` gets a rule for line styles; `tech.md` is unchanged.

## 9. Risks

| Risk | Why it matters | Handling |
|---|---|---|
| Ruffle renders strokes differently (width, caps, hairline) | The whole feature is visual | Gate (REQ-KEY-060), pixel e2e on DEMO_C |
| Assistants write bad geometry (wrong attach points) | The model now does arithmetic | One complete worked example, the repair loop, and the claim in the write-up limited to what was run |
| Prompt grows by about 2.5 KB | More room for mistakes, longer kit | Keep the section compact; measure |
| 1440 frames × 12 layers | File size and compile time | Measure in task 5; CWS size reported |
| Time: 12 days to the deadline, and deploy and video are not part of this | Scope creep would break the submission | Branch, gate, and a freeze date (tasks.md) |
