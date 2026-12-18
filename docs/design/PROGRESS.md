# Design progress

| Step | Artefact | Approved |
|---|---|---|
| 0. Should it exist | docs/design/00-should-it-exist.md | 2026-12-18 |
| 1. Brief | docs/design/01-brief.md, docs/design/content.md | 2026-12-18 |
| 2. References | docs/design/02-references.md | 2026-12-18 |
| 3. Style tiles | https://claude.ai/artifact/2svv7cWMdBnxiz4D1MHcqY ("banki style") | 2026-12-18 |
| 4. System | docs/design/DESIGN.md, app/src/styles/tokens.css, app/src/components/ | 2026-12-18 |
| 5. Key widget | | |
| 6. Critique | | |
| 7. Use it | | |

## Notes (step 3)

- Every "calm and clean" round read as boring. Cause: the brief's feel line was the lead's guess. Step 1 feel was redone from the owner's picks on 2026-12-18.
- Old boards were deleted. Owner liked two landing page looks (teal + yellow, warm peach), not their copy.
- Current: "Low sun" (Headspace system, drawn but calm); owner likes it. Earlier four Fable tiles read as AI-made.
- User voice research: docs/design/research-user-voice.md (no Reddit; HN and Anki forums).
- Ground: cream (#FBF3E4) stays. The detector flags cream as an AI default; the owner chose it anyway (2026-12-18).
- UI pieces stay clean (soft round corners); only the drawings are hand-made. Hand-drawn card edges were tried and rejected (2026-12-18).

## Notes (step 4)

- Stack (lead's call): React + TypeScript + Vite web app; desktop later via Tauri, phones later via Expo. Behaviour from react-aria-components, restyled.
- Fonts bundled via @fontsource, never Google.
- Review card: "Show answer" button first, then the four rate buttons. Hidden answer takes no room.
- The answer reveal is instant for now; the slide-up animation broke visibility and was removed. Redo it in step 5.
- Style page reorganised, then restored to the approved look after the owner flagged drift.
