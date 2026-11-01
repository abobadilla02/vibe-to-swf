# Product Vision — Vibe-to-SWF

## The Resurrection Angle

Ruffle brought back Flash *playback*. We bring back Flash *authoring* — but
reimagined so that the author is a natural-language prompt and the compiler is
an AI-augmented pipeline that has never touched Adobe tooling.

The SWF container format is a precisely specified binary format that outlived
its runtime. Millions of SWF files are playable today via Ruffle. What died was
the ability to *create* new ones without proprietary software. We fix that.

## What It Is

Vibe-to-SWF is a compiler: `prompt → Scene Spec → Flat IR → SWF bytes`.

A user types "a pulsing neon green digital rain over 60 frames." Seconds later,
a byte-valid SWF file plays in an embedded Ruffle player. The user can download
it and it will play in any Flash-compatible player, forever.

No Adobe products. No Flash IDE. No `.fla` files. No ActionScript.
Pure geometry, compiled from intention.

## What It Is Not

- Not a general ActionScript runtime or AVM emulator.
- Not a Flash decompiler or SWF editor.
- Not a replacement for Ruffle (we depend on Ruffle for preview).
- Not a service that hosts or plays third-party SWF files.

## Target Users (Hackathon Scope)

Developers and creative coders who want to generate SWF animations
programmatically — as a novelty, as an archival tool, or as a demonstration
that a 25-year-old binary format is still compilable from a text prompt.

## MVP Acceptance Targets

A. "Pulsing neon green digital rain over 60 frames" → plays in Ruffle, loops.
B. "Three concentric rings that rotate and pulse in different colors."
C. A deliberately invalid prompt or spec yields clear, machine-readable,
   repairable diagnostics (JSON-pointer paths, suggested fixes).

## Stretch Goals

- Vision-model feedback loop: render a frame image, critique it, revise the
  Scene Spec, recompile. Self-healing animation authoring.
- Glow effects via layered-stroke fallback (no SWF filter support needed).

## Branding Rules

- Always say "SWF" or "Flash-compatible", never use Adobe or Macromedia
  logos, trade dress, or product names.
- The project name is "Vibe-to-SWF". The tagline: "Flash authoring, resurrected."
