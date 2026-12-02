# scene-keyframes — Implementation Tasks

**Version:** 0.1.0
**Status:** Tasks 1-3 merged into `main` on 2026-12-01 by the owner's decision. The gate (REQ-KEY-060,
end of Nov 27) was not met, because `DEMO_C` depends on task 4; the owner chose to ship the tested parts
(lines and tracks) and leave parent attachment out. Task 4 is started but untested, kept in a git stash
("task 4 wip (untested)"). Tasks 5-6 not started.

## Schedule (today is 2026-11-22; submission is 2026-12-04, 2:00 PM PST)

| Dates | Work |
|---|---|
| Nov 22-23 | Tasks 1, 2 |
| Nov 24-25 | Tasks 3, 4 |
| Nov 26-27 | Task 5 and the gate (end of Nov 27) |
| Nov 28-29 | Task 6, only if the gate passed |
| Nov 30 | Feature freeze. The AWS Free plan also ends this day |
| Dec 1-3 | Deploy, final checks, video, submission. Nothing new |

The deploy, the live URL and the video are not in this spec and are owner steps. They need the whole
of the last days, so a failed gate means stopping, not extending.

## Task 1: Schema, vocabulary and validation  (REQ-KEY-001, 002, 010, 011, 013, 020, 022, 023, 030..032, PROP-KEY-006)
- Types, `SCENE_VOCABULARY`/`SCENE_LIMITS` (`maxFrames` 1800), drift guards.
- Strict validation with JSON Pointer paths for the new fields; parent rules (earlier layer, depth 8,
  element range, uniform scale for parents).
- Mutation property test (PROP-KEY-006). Existing validate tests unchanged.
- **Done.** 50 new tests; 4 deliberate validator mutations were each caught. Two things done here that the
  plan placed later: (a) the prompt text for `line`, `track` and `parent` (REQ-KEY-040) was written now,
  because the vocabulary test requires every vocabulary word to appear in the prompt; the worked example
  `DEMO_C` is still task 5. (b) `compile()` refuses a spec that uses a line or a track with the
  `FEATURE_NOT_READY` diagnostic, and `expand`/`assemble` throw if reached; tasks 2 and 3 remove these
  guards, and the temporary test that pins them.

## Task 2: Line shape end to end  (REQ-KEY-003..005, PROP-KEY-004)
- Shape-library key, `assemble` emission, bounds.
- Oracle line-style walker, written without importing swf-core. Add a swf-format-notes rule.
- Differential test: compile → oracle → decode.
- First Ruffle look: a single line, rotated, in a throwaway spec; note caps and thin-stroke behaviour.

## Task 2 result
- **Done.** Lines compile to a stroke-only DefineShape3; the writer no longer warns `OPEN_PATH` for
  unfilled paths and refuses a style index it cannot encode; the oracle checks line styles, style
  indices and shape bounds without importing swf-core. Ruffle, measured in the e2e: strokes have the
  right thickness, 0.5 pt stays visible, ends get caps, rotation pivots on the start point, and stroke
  thickness scales with the instance.

## Task 3: Track generator  (REQ-KEY-012..016, PROP-KEY-001)
- **Done.** `track` compiles and is taught by the prompt; `parent` and `attach` still validate but are
  refused by `compile()` and not taught, until task 4 (`TRACK_PARENTS_COMPILE`). Keyframe values are
  range-checked. REQ-PRM-011 now honours a requested length for track scenes. Ruffle: a keyframed
  line slides and rotates on screen. Found and fixed three older bugs on the way: an opacity of 64 or
  more drew the element invisible (CXFORM width overflow), MATRIX translate or scale past 31 bits was
  truncated, and `readSB` decoded 31-bit negatives wrongly. Opacity is now clamped to 0..1 where it is
  written, so a spec whose opacity leaves 0..1 can produce different bytes than before (the rendering
  was already the same below 64, and broken above); no golden hash changed.
- When `track` compiles: add it to `COMPILABLE_GENERATORS`, remove the `FEATURE_NOT_READY` guard, and
  check the prompt then teaches `track`, `parent` and keyframes (REQ-KEY-043). The prompt test that
  forbids those words runs only while `track` is held back.
- `evalTrack`, element construction, defaults, `track` expansion.
- Property test for keyframes and bounds between them.

## Task 4: Compose pass  (REQ-KEY-020..024, PROP-KEY-003)
- Pass between expand and shape library, skipped without parents.
- Property test against the independent formula.

## Task 5: DEMO_C and the gate  (REQ-KEY-041, 060, PROP-KEY-002, 005)
- Build the figure, tune it against a Ruffle screenshot, add golden hash.
- Studio: third example. e2e pixel checks: stroke colour present, forearm moves with the arm,
  figure not clipped, loop closes.
- **Gate, end of Nov 27:** all of REQ-KEY-060 true, `npm run check` and the e2e green, and the four
  legacy golden hashes unchanged. Otherwise stop, record why in KIRO_USAGE.md, and do not merge.

## Task 6: Prompt, kit and docs  (REQ-KEY-040, 042, 050, 051)
- Generated prompt text and its tests; DEMO_C in the kit.
- README, SUBMISSION, KIRO_USAGE; measure the prompt size and the CWS size of DEMO_C.
- Run a real assistant against the new kit with a simple figure request, and record exactly what
  happened, including failures. Do not claim more than that run shows.

## Task 7 (stretch, only after Task 6): polygon shape, or a stick-figure rig with named poses
- Separate spec. Not started unless the gate passed and the freeze date has not.
