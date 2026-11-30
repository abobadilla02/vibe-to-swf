# scene-keyframes — Implementation Tasks

**Version:** 0.1.0
**Status:** Task 1 done 2026-11-22 on branch `feature/keyframes`. Tasks 2-6 not started. Gate: end of Nov 27.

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

## Task 3: Track generator  (REQ-KEY-012..016, PROP-KEY-001)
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
