# Demo video script (draft, target 2:40, hard limit 3:00)

Required by the rules: prompt, then SWF, then it plays in Ruffle; and diagnostics on invalid
input. Record at 1080p, browser zoom 110%, Studio at the live CloudFront URL.

**Before recording:** run `npm run doctor -w services/generate` and one `smoke`. Pick the branch:

- **Branch L (live):** generation works. Use the prompts below.
- **Branch K (kit):** generation is not live, but you have an assistant. Press "Copy prompt kit",
  paste the reply into the editor, compile. Say plainly that an outside assistant wrote the spec
  and show the kit and the fix request. This is real prompt-to-SWF and needs no hosted model.
- **Branch O (offline):** it does not. Do not fake it. Use the two example buttons and the editor,
  and say plainly in the voice-over that the model step is shown in the attempts timeline from the
  recorded run, not live. Never show a hand-written spec as if a model produced it.

| Time | On screen | Say |
|------|-----------|-----|
| 0:00-0:15 | Title card: "Vibe-to-SWF. Flash authoring, resurrected." Then the empty Studio. | "Ruffle brought Flash playback back. Nobody brought back authoring. This compiles a sentence into a real SWF file, with no Flash tools and no ActionScript." |
| 0:15-0:50 | **L:** type "pulsing neon green digital rain over 60 frames", Generate. Preview plays and loops. **O:** click "Neon digital rain". | "The model only writes a small JSON Scene Spec. It never writes coordinates or bytes. Everything after that is a deterministic compiler." |
| 0:50-1:15 | Point at the Scene Spec editor, then the "Identical bytes" badge (check its exact wording and position in the build you record). | "That JSON compiles in a browser worker. The server compiled the same spec and the SHA-256 matches, so what you preview is exactly what you download." |
| 1:15-1:40 | Click Download. Open the file in a second Ruffle tab or the desktop player. | "It is a plain SWF, version 6, no ActionScript. It plays anywhere Flash content plays." |
| 1:40-2:05 | **L:** "three concentric rings that rotate and pulse in different colors". **O:** click "Concentric rings". | "Second animation: rings, rotation, pulsing. Same pipeline, same guarantees." |
| 2:05-2:30 | In the editor change `"frameCount": 60` to `0`. Show the Problems list, click the entry, cursor jumps to the field. | "Invalid input does not just fail. Every problem has a JSON Pointer path and a repair message. When the model gets it wrong, those same diagnostics go back to it for up to three repair attempts." |
| 2:30-2:50 | Quick cuts: `.kiro/specs`, `.kiro/steering`, a hook firing, the MCP tools in Kiro, the test run. | "Built with Kiro: specs for every package, steering for the SWF traps, hooks that lint the specs, an MCP server for agents, and property tests that found real bugs." |
| 2:50-3:00 | URL and repo on screen. | "Live at the URL below. MIT licensed." |

## Shots to capture separately (cut in if time allows)

- A hex view of the first bytes: `46 57 53 06` (FWS, version 6).
- The test summary and the e2e "56/56 checks passed" line.
- The Kiro MCP panel listing the four tools (only if the owner registered the server).

## Do not say

- Anything implying Adobe or Macromedia tools or branding. Say "SWF" or "Flash-compatible".
- That it works in every player. Only Ruffle has rendered these files.
- That the model never errs. It does; the repair loop is the point.

## Recording the browser part (scripted)

`npm run record-demo -w apps/studio -- https://<your-site>.vercel.app` drives the live Studio in real
Chrome and writes `apps/studio/demo/out/studio-demo.mp4` (1920x1080, H.264, about 80 s). It plays the
same way every take: title card, Example A, the hash, export, Example B, Demo C (break `frameCount`,
jump to the problem), Copy prompt kit, end card. Captions are on by default and double as the
voice-over script; add `--no-captions` for a clean take to talk over. Without a URL it records a
local static build, which is what Vercel serves.

To include a real assistant's reply: save it unedited to `apps/studio/demo/reply.txt` and run with
`DEMO_ASSISTANT="<assistant name>"`. The caption names the assistant, and the video shows whatever
happened (compiled, or its problems). Without the file that segment is skipped.

Record separately with macOS screen recording (Cmd+Shift+5), about 40 s: `.kiro/specs`, one
steering file (`swf-format-notes.md`), a hook firing on save, and the MCP tools answering in Kiro.
Then put both in one editor (iMovie works), add your voice, and keep the total under 3:00.
