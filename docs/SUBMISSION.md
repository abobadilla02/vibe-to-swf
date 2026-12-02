# Vibe-to-SWF: submission write-up (draft)

Category: **Resurrection**. Tagline: **Flash authoring, resurrected.**

Fill the `TODO` markers before submitting. Nothing below is claimed that the repo cannot show.

## What it is

Ruffle brought back Flash playback. What stayed dead is making new files without proprietary
tooling. Vibe-to-SWF is a compiler: a sentence becomes a validated Scene Spec, which a deterministic
pipeline compiles to a byte-valid SWF that plays in Ruffle and downloads as a normal file.

`prompt → [LLM] → Scene Spec → expand → flat IR → SWF writer → bytes`

## Related work

- **ByteCraft** (Samsung SAIL Montreal, research preprint, 2025) generates SWF games and animations
  from prompts by writing the file's bytes directly; its authors report 0.4 to 1.2% of files fully
  working and 4.8 to 12% partly working. Vibe-to-SWF takes the opposite route: the model writes only a
  validated JSON spec, and a deterministic compiler writes the bytes.
- **Desktop authoring** still exists in a proprietary tool in maintenance mode. **Open-source SWF
  writers** (SWFTools, swfmill, Ming) are C/C++ tools that are unmaintained or sporadically
  maintained, and none runs in a browser or takes a prompt.
- **AI animation generators** produce video files, not SWF.

We found no other tool that turns a prompt into a validated, byte-reproducible SWF in the browser,
but that is as far as our searches go, not a proof.

## Why it is not a wrapper

- No Flash-to-HTML5 converter, no proprietary project files, no ActionScript. The SWF writer is written from the
  format up: MSB-first bit packing, RECT/MATRIX codecs, DefineShape3, DefineSprite, PlaceObject2,
  SetBackgroundColor, FWS and zlib CWS.
- The model never emits coordinates or bytes. It emits a small JSON Scene Spec. Geometry, circle
  and ring curves, easing and per-frame placement are computed by code from a seeded RNG.
- The output is reproducible: the same spec gives byte-identical files, with SHA-256 golden hashes
  for both demos. The Studio compiles in the browser and shows whether it matches the server's bytes.
- An independent validator (`swf-oracle`) shares no code with the writer. It caught real bugs the
  writer's own round-trip tests could not (see below).

## How the AI is used, and checked

Claude Sonnet 5.5 on Amazon Bedrock writes the Scene Spec as plain JSON text. The service parses it
and validates it against a schema, semantic rules and a trial compile. Failures go back to the model
as JSON Pointer diagnostics for at most three repair attempts. The system prompt is generated from
the validator's own vocabulary, so prompt and schema cannot drift apart. The Studio shows the
attempts timeline.

## Using it without a model key

The hosted prompt box needs a model account. The Studio also works with no key: "Copy prompt kit"
builds the same instructions the server uses, any AI assistant writes the Scene Spec, and pasting
it back compiles it in the browser. Prose and code fences around the JSON are stripped, and
"Copy fix request" sends the JSON Pointer diagnostics back to the assistant. This keeps the
product usable on any account, and it keeps the rule that the model only writes a validated spec.

## How Kiro was used

(Details with concrete examples are in [KIRO_USAGE.md](../KIRO_USAGE.md).)

- **Specs:** requirements with EARS-style ids, design and tasks for swf-core, scene pipeline,
  Studio, infra and MCP server, written before code. Property ids (`PROP-*`) link requirements to tests.
- **Steering:** product, tech, structure, hackathon rules, and `swf-format-notes.md`, a list of
  binary-format traps (FileLength is uncompressed even for CWS, tag 2 vs 32 colour format, header
  FrameCount, curve deltas). It was written as rules, then each rule became a test.
- **Hooks:** spec lint (id uniqueness and numbering), usage-log sync, oracle check on tag changes,
  tests on save for the core packages.
- **MCP:** a local server with `validate_scene`, `compile_scene`, `inspect_swf`, `diff_swf`, so an
  agent can check a spec and inspect a file without leaving the editor.
- **Property-based testing:** codec round trips, bit-width bounds, IR invariants, policy generation.

## Bugs the checks found (use 2-3 in the video or page)

- The first golden file wrote shapes as DefineShape (tag 2), which stores RGB, with RGBA colours.
  Round-trip tests passed because the codec was symmetric. The independent oracle flagged it, and
  the writer now emits DefineShape3.
- The signed bit-width formula in the first spec overcounted for exact negative powers of two
  (`minSignedBits([-1])` gave 2, not 1). The tests written from the spec failed at once, so the spec
  was corrected and the code uses an iterative search.
- The first rain demo looked like one moving line. Looking at the rendered frame led to a new
  optional `spreadY` parameter.
- The stack test showed a TLS 1.2 minimum is ignored by CloudFront on the default certificate, so the
  claim was removed from the spec instead of kept.

## Honest limits

- Only Ruffle has rendered these files; other players are untested.
- Cross-engine float determinism is untested (Node and Chrome both run V8).
- Accessibility is automated basics only, not a full audit.
- The API key is public by design (it is served in `config.json`). The real limits are the prompt
  cap, token and attempt bounds, and the budget and invocation alarms.
- Hosted prompt generation never ran live: the AWS account had zero Bedrock quota and the increase
  was refused. The live site therefore uses the prompt kit with an outside assistant; the generate
  Lambda and its repair loop are tested only against a scripted model.
  Until a live call succeeds, say so here and in the video.

## Links

- Live demo: https://vibe-to-swf.vercel.app (static deploy on Vercel)
- Repo: https://github.com/abobadilla02/vibe-to-swf (MIT, `.kiro/` committed)
- Video: TODO (3 minutes or less)

## Pre-submission checklist

- [ ] Account on a Paid plan, Anthropic form submitted, `npm run doctor -w services/generate` clean
- [ ] `cdk bootstrap`, then `npm run deploy -w infra/cdk` with an alert email; subscription confirmed
- [ ] One live `smoke` call succeeded; Demo A and B generated from prompts on the live site
- [ ] `.wasm` served as `application/wasm` (check the network tab on the live site)
- [ ] `npm run check` and `npm run e2e -w apps/studio` pass on the final commit
- [ ] `.kiro/` committed and not gitignored; `.kiro/settings/mcp.json` present
- [ ] KIRO_USAGE.md current; README matches the deployed behaviour
- [ ] Video recorded and under 3:00; submitted before Dec 4 2026, 2:00 PM PST
