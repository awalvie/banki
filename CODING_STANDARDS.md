# Coding standards

Read during review. Mechanical rules (tokens, raw hex, fonts, gaps, button lines, word count) are checks in `just audit`; this file holds the judgement calls.

## UI

- **The owner's bar.** Check the diff's screens against "The owner's bar" in `docs/design/DESIGN.md`, on the `just shots` contact sheets for phone and desktop. A reviewer's "looks fine" is not a pass: name each bar line and the state you checked it on.
- **One layout per kind.** A new screen of a kind that exists (result, empty, dialog, sheet) copies that kind's layout and component, not a lookalike.
- **Copy.** Screen text comes from `docs/design/content.md`. A change that adds or edits screen text edits that file in the same commit.
- **Every state.** A new screen or state gets a step in `app/tests/walk.mjs`, so the audit sees it.

## Decisions

- A design or product decision made during the work lands in `docs/design/DESIGN.md` (or an ADR) in the same branch. Chat is not a record.
