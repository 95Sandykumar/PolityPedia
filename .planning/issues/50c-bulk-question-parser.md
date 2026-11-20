---
id: 50c-bulk-question-parser
status: done
type: afk
depends_on: [49-subjects-and-topics]
---
# Mock editor 3 of 6: bulk question paste parser (pure function)

## Context
PolityPedia is a Next.js web app in `web/`. Conventions: `web/CLAUDE.md`, `web/AGENTS.md`, `web/DESIGN.md`. Design: `.planning/intake/2026-11-06-teacher-v1.1/design.md` sections 5 and 6. Slice of ticket 50. This slice is one pure module, no DB and no UI.

## What to build
Pure function `parseBulkQuestions(text)` (put it in `src/lib/questions/`) returning rows with per-row errors. Format:
```
1. Who wrote Leviathan?
(A) Locke (B) Hobbes (C) Rousseau (D) Mill
Ans: B
Exp: Hobbes, 1651.
Topic: Western political thought
```
Accept `a)`/`(a)`/`A.` option styles, Hindi text, options on separate lines or on one line, missing Exp/Topic. A row is invalid (with a clear error) for: broken option count, missing or unknown answer, empty stem. Max 200 questions per paste (a 201st returns an overall error and no rows are accepted).

## Test that proves it
12+ cases including Hindi, option styles, options on separate lines, broken option count, missing answer, answer not among options, missing Exp/Topic, blank lines between questions, 200 rows ok and 201 rows refused. `npm test`, `npm run typecheck`, `npm run build` pass.

## Scope guard
No UI, no API, no migration. No .docx import. Do not edit package.json.

<!-- ralph 2026-11-18T08:36:47.572Z: committed + tests pass -->
