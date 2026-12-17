# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Delegated: the lead picks the stack later. Must run as a desktop app (Linux, Mac, Windows) and in the browser from one codebase, with a phone app later.

## Users

All Anki users who want out of Anki's dated UI but don't want to lose their decks or review progress. The owner is one of them: a developer on Linux. They study daily, often in short sessions at a desk, keyboard in hand.

## Product Purpose

banki is an open source, modern spaced-repetition flashcard app. It reviews cards with the FSRS scheduler and imports Anki decks (`.apkg`) with their review history, so moving over doesn't mean starting from zero. Success for v1: an Anki user imports a deck, reviews with the keyboard, and doesn't want to go back.

## Positioning

Anki's decks and progress, without Anki's UI. Free, open source, no account.

## Operating Context

- Daily review sessions: show card, flip, rate (Again, Hard, Good, Easy), repeat. Mostly keyboard.
- Moving in: export from Anki (File → Export → Anki Deck Package, with scheduling info), then import.
- Desktop first, browser too. Data stays on the device.

## Capabilities and Constraints

- v1: import `.apkg` with progress; review with FSRS; add and edit simple front/back cards; a list of decks.
- Not in v1: sync, add-ons, phone app, shared decks.
- No accounts, no ads, no income code (the owner can't earn income yet). Export always possible.
- Undecided: whether `.apkg` review history maps cleanly to FSRS (to be checked before scope is locked).

## Brand Commitments

- Name: banki (lower case).
- Voice: plain, short, friendly words. No Anki jargon ("notes vs cards").
- Not a game: no streak guilt, mascots or confetti. Not a power tool: no settings maze.
- Feel (from the design process): calm and clean, quick with the keyboard, a little warmth. Owner leaned toward a warm, friendly direction (oat ground, white cards, tangerine) but wants a real identity of its own and dislikes loud display fonts.

## Evidence on Hand

- Screen list and real copy: `docs/design/01-brief.md`, `docs/design/content.md`.
- References with likes and dislikes: `docs/design/02-references.md`.
- No users, testimonials or numbers yet. Never invent them.

## Product Principles

1. Moving from Anki must be painless: decks and progress come over.
2. The review loop is the product: fast, calm, keyboard first.
3. Plain words over Anki's words.
4. Progress without pressure.
5. Your data, on your device, always exportable.
