# Hackathon Rules & Constraints — Kiroween 2026

## Category

**RESURRECTION** — bring a dead technology back to life, reimagined with
today's innovations.

## Hard Rules

1. **New project only.** All code must be written within the contest period.
2. **Public GitHub repo.** OSS license: MIT.
3. **`.kiro/` committed and NOT gitignored.** Specs, steering, hooks — all
   committed. This is a judging criterion.
4. **Live demo URL** accessible to judges at submission time.
5. **Demo video** ≤ 3 minutes. Show: prompt → SWF → plays in Ruffle.
   Show diagnostics on invalid input.
6. **KIRO_USAGE.md** in the repo root. Documents how Kiro features were used:
   specs, steering, hooks, MCP, property-based testing.
   **Update after each phase.**
7. **Deadline: December 4, 2026, 2:00 PM PST.**

## KIRO_USAGE.md Update Policy

After completing each spec/task phase, append a section describing:
- Which Kiro feature was used
- What problem it solved
- A concrete example (e.g., the property that caught a bug)

## What Judges Are Looking For (Inferred)

- Genuine resurrection (SWF as a live output, not just converted HTML5)
- AI integration that is meaningful, not cosmetic
- Use of Kiro features (specs, steering, hooks, MCP)
- Working demo — it must actually play in Ruffle

## What Not to Do

- Don't wrap an existing Flash-to-HTML5 converter.
- Don't produce SWF files that only work in one specific Ruffle version.
- Don't let the LLM emit raw binary or SWF structures directly.
- Don't skip the validation oracle.
