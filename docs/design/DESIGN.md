# banki design

Approved look: the "banki style" page (https://claude.ai/artifact/2svv7cWMdBnxiz4D1MHcqY), step 3, 2026-12-18.
Values live in `app/src/styles/tokens.css`. Components read only the semantic names there.

## In one line

Headspace's system, banki's own drawings. Drawn but calm. A tool, a bit serious, a bit round.

## Rules

1. **Drawings carry the hand-made feel. The UI stays clean.** Cards, buttons and panels are soft and round, with no wobbly edges, outlines, or fake paper. Hand-drawn UI was tried and rejected.
2. **Every drawing means something.** A deck's cover, the import box, the done-for-today window. No decoration for its own sake, and never the same drawing twice on one screen.
3. **One warm colour owns a surface.** Flat colour, edge to edge, behind a drawing. No gradients.
4. **Plain ground, lots of room.** One idea per surface. Colour goes in drawings and fields; the working parts stay quiet.
5. **Little text.** Show, don't label. No key hints or help lines on the main screens.
6. **Every element has a job.** If you can't say why it's there, remove it.

## Colour

| Name | Light | Dark | Use |
|---|---|---|---|
| `--bg` | paper `#FBF3E4` | `#15242E` | the ground |
| `--bg-sunk` | sand `#F1E4CC` | `#0F1A22` | panels behind |
| `--surface` | cream `#FFFCF5` | `#1D303C` | the card face |
| `--text` | ink `#15323A` | `#F3EADA` | text |
| `--text-muted` | `#55696C` | `#9FB0B5` | answers, meta |
| `--accent` | fjord `#1B6F70` | `#E9B04F` | one main action ("Good") |
| `--progress` | sun `#F6B93B` | `#E9B04F` | sun, bars, the wavy rule |
| `--danger` | cabin `#D9532F` | | errors only |

The palette (sun, peach, fjord, fjord-soft, cabin, mist) is for drawings and deck fields.
Cream is the owner's choice and stays, even though the detector flags it.

Dark mode: one deep blue-grey, outlined quiet buttons, a softer yellow accent, and the sun becomes a moon.

## Type

- **Gabarito** (700–800): the word on a card, titles, button labels.
- **Onest** (400–600): everything else.
- Sizes: 13 · 15 · 17 (body) · 20 · 24 · 34 · 48, and the card word at 56–88.
- Fonts are bundled, never loaded from Google.

## Shape and space

- Radius: 12 small · 20 grouped buttons · 28 card face · 32 panels · pill for stand-alone buttons.
- Space in 4px steps. Hit areas at least 44px.

## Motion

- Fast (120ms) for press and hover, 220ms to show an answer or move a card, 600ms only for "Done for today" (the sun sets).
- Show answer: the wavy rule draws itself and the answer slides up.
- Rate: the button dips, the card leaves left, the next one comes in from the right.
- All motion is off under reduced motion.

## Key pieces

- **Review screen ("Horizon").** The deck's drawing is a strip across the top. The sun walks a dotted path as progress and sets when you're done. Below it: the deck emoji, the deck name and a round × to exit (Esc works). No "12 of 47". Then the card face. Below it, one wide "Show answer" button (Space); once shown, it becomes four rate buttons (1–4): Again · Hard · Good · Easy, each with the next interval. Good is the accent.
- **Deck covers.** Each deck has a drawing (used on the review strip and in the deck list) and an emoji the user picks.
- **Buttons.** Primary: accent fill, pill. Secondary: 2px inset ink ring, pill. Quiet: `--control` fill, radius 20.

## Building

- Behaviour from React Aria Components (keyboard, focus, menus). Restyle it fully; it must never look stock.
- One-job libraries: sonner (toasts), vaul (drawers), cmdk (command menu). Don't hand-build these.
