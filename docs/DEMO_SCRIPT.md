# Demo video script (target 2:45, hard limit 3:00)

Required by the rules: prompt, then SWF, then it plays in Ruffle; and diagnostics on invalid input.
The live site runs with no hosted model, so the prompt step goes through the prompt kit and an outside
assistant. Say so plainly; never show a hand-written spec as model output.

## Before recording

1. Deploy (`main`) and open the live URL once to check both examples play.
2. Optional but recommended: copy the prompt kit for "two neon stick figures dancing in a disco"
   (or your own request), paste it into an assistant, and save its reply **unedited** to
   `apps/studio/demo/reply.txt`. Note the assistant's name.
3. Record the browser part:
   `DEMO_ASSISTANT="<assistant name>" npm run record-demo -w apps/studio -- https://<site>.vercel.app --no-captions`
   (keep captions on for a rehearsal take: they show the lines below at the right moments).
4. Record the Kiro part yourself (Cmd+Shift+5), about 35 s: see part 2.
5. Edit in iMovie: part 1, part 2, part 3. Record the voice-over last, reading the lines below.

## Part 1: the Studio (recorded by the script, about 80 s, plus 15 s if reply.txt exists)

| Time | On screen | Say |
|------|-----------|-----|
| 0:00 | Title card | "Ruffle brought Flash playback back. Vibe-to-SWF brings back open authoring: a sentence in, a real SWF file out, with no Flash tools and no ActionScript." |
| 0:06 | Neon digital rain loads and plays | "This is a Scene Spec, a small JSON file, compiled right here in the browser into SWF bytes and played in Ruffle." |
| 0:14 | Editor highlighted | "An AI model only ever writes this JSON. When research models write SWF bytes directly, most of the files don't fully work. Here the model never touches bytes: every coordinate comes from a deterministic compiler." |
| 0:24 | Build info highlighted | "Same spec, same bytes, every time: the SHA-256 is right there. And an independent validator, sharing no code with the compiler, checks its output across thousands of test cases." |
| 0:30 | Export SWF | "Export downloads exactly what you're watching: a standard 9 KB SWF 6 file, with no ActionScript." |
| 0:36 | Concentric rings | "Three rings, rotating and pulsing at different speeds. Same pipeline, same guarantees." |
| 0:43 | frameCount set to 0, Compile | "Now let's break it." |
| 0:48 | Problems list | "It doesn't just fail. Each problem names the exact field with a JSON Pointer, and what it must be." |
| 0:53 | Problem clicked, value selected | "One click takes you to the value. Copy fix request sends these same diagnostics back to whichever model wrote the spec." |
| 1:03 | Prompt typed, Copy prompt kit | "No account and no key: the prompt kit is generated from the validator's own rules, and works with any AI assistant." |
| 1:13 | (if reply.txt) reply pasted and compiled | "This reply came from [assistant]. Paste it in, prose and code fences included, and it's validated and compiled." If it had problems instead: "It got something wrong, and the fix request tells it exactly where." |
| end | End card with URL | (silence, or) "Live at the link below." |

## Part 2: how it was built with Kiro (you record, about 35 s)

| On screen | Say |
|-----------|-----|
| `.kiro/specs` folder, open `swf-core/requirements.md` | "Every package started as a Kiro spec: requirements, design and tasks, before any code." |
| `.kiro/steering/swf-format-notes.md` | "Steering holds the binary-format traps, like the file length being uncompressed even in compressed files. Each rule became a test." |
| Save a spec file, show the hook output | "Hooks lint the specs on every save and keep the usage log current." |
| Kiro chat calling `validate_scene` or `compile_scene` | "And an MCP server gives Kiro agents the same compiler: validate, compile, inspect and diff SWF files without leaving the editor." |
| Test run summary (`npm run check`) | "Hundreds of property and unit tests, plus real-browser checks, found real format bugs before any user did." |

## Part 3: close (about 10 s)

| On screen | Say |
|-----------|-----|
| Live URL and repo URL | "Vibe-to-SWF. Flash authoring, resurrected. Open source, MIT licensed, and live at the link below." |

## Do not say

- Adobe or Macromedia product names, or show their logos. Say "SWF" or "Flash-compatible".
- "The first AI SWF generator": a research model (ByteCraft) generated SWF bytes from prompts first.
  The difference worth stating is the approach (validated spec, compiler, independent validator).
- "Works in every player": only Ruffle has rendered these files.
- That the site generates from a prompt by itself: on the live site an outside assistant writes the spec.
- "Video" for the output: it is a SWF animation.

## Recording notes

`npm run record-demo -w apps/studio -- <url>` writes `apps/studio/demo/out/studio-demo.mp4`
(1920x1080, H.264). Without a URL it records a local static build, which is what Vercel serves.
Captions are on by default and match the lines above; `--no-captions` gives a clean take to talk
over. Without `apps/studio/demo/reply.txt` the pasted-reply segment is skipped.
