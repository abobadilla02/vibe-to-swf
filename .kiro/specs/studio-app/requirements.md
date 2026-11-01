# studio-app — Requirements

**Version:** 0.1.0
**Status:** Not started — blocked on scene-pipeline completion.

## Scope

`apps/studio` (React 19 + Vite 8 SPA) and `services/generate`
(AWS Lambda + Bedrock for LLM calls).

## Components

- **Prompt input** — text area, submit button, loading state
- **Scene Spec viewer** — JSON viewer showing the validated Scene Spec produced by the LLM
- **Ruffle preview** — embeds Ruffle selfhosted, loads SWF bytes via `DataLoadOptions.data`
  (not a URL — raw `Uint8Array` passed directly to `player.load({ data: swfBytes })`)
- **Export SWF button** — downloads the exact bytes shown in the preview

## Services/generate Lambda

- Receives: `{ prompt: string }` in request body
- Calls: Bedrock (Claude 3.5 Sonnet) with a system prompt enforcing Scene Spec JSON schema
- Returns: `{ sceneSpec: object }` (validated JSON)
- Auth: `x-api-key` header checked against value from AWS Secrets Manager

## Key Technical Notes

- React 19: use `ref` as a prop (no `forwardRef`). Use `createRoot`. No `ReactDOM.render()`.
- Ruffle `.wasm` must be served as a static asset — it cannot be bundled.
  Place Ruffle assets in `apps/studio/public/ruffle/` and set `publicPath`.
- The Studio can also run the compile pipeline in-browser (Worker) so preview
  does not require a round-trip to Lambda for the SWF bytes — only the LLM call
  goes to Lambda.

## Prerequisite

`scene-pipeline` spec and tasks must be complete before this spec is detailed.

---

_Detailed requirements, design, and tasks to be written in Phase 3._
