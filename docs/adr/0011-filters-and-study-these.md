# Stars, tags, filters and Study these

Decided 2026-12-22 (issue #40).

## Star

- A star is Anki's card flag (`card.flags`, 1 to 7 in the low three bits). Any flag is a star.
- A new star is flag 2, Anki's orange. It does not mix with red, which many people use for "something is wrong here". Unstar sets 0. Undo gives the old number back.
- A star is on one card, not on its partner.
- A star does not date the progress (`modified_at` stays), as with Pause.
- Import brings the flag of a new card. Export writes it. **Update it** leaves the star of a card that banki has, as it leaves Pause.

## Tags

- Tags are on the note, so the cards of one note share them.
- Typed text follows Anki: spaces part the tags, `::` makes levels, an empty level is `blank`, one tag once whatever its case, in order of the alphabet. A tag takes the spelling that another note has already.
- A change of tags is an edit of the note: `mod` moves, so **Update it** keeps banki's tags over an older file, and takes the tags of a newer one.
- The tag filter also finds the tags under a tag: `norsk` finds `norsk::verb`.

## Filters

- **Starred**, **Often forgotten**, **Paused** and one tag. All that are on must match, with the search.
- A chip shows only when it finds a card in the deck.
- **Often forgotten** is 8 lapses or more, Anki's default leech threshold. It is read from `card.lapses`. Nothing is stored and nothing is paused.

## Study these

A review of the cards that the search and the filters show, without the paused cards and the cards that banki cannot show. There is no cap: the person picked the cards and sees how many, each rating is saved at once, and the run can stop at any time.

- **A card that a normal run would hold** (due, or new) is rated as always.
- **A new card counts against new cards a day.** It is new work for the person, whatever button started it. It can be past the limit, as with "Study 10 more".
- **A card that is not due** (a review card due on a later day, or a learning card that waits for more than 20 minutes):
  - **Again** is a lapse, as always. The person did not know it.
  - **Hard, Good and Easy** give FSRS the true time since the last review. The card never becomes due sooner than it was. Without this limit, a card whose interval is longer than its memory (a date set by hand, an import from the old Anki scheduler) comes back sooner after a right answer.
  - **A card that was rated today** (or has nothing to count days from) does not change at all for Hard, Good or Easy. banki adds one history row of Anki's kind `cram`, which does not count for the schedule. Without this rule, the same set studied three times in a row pushes each card further away each time.
- The history row of another early answer has the kind `filtered`, as in ADR 0008.
- Undo works as in any run.
- This rule also holds in **Study ahead** (ADR 0008), where it changes nothing: those cards are due tomorrow at the latest and were not rated today.

### Not chosen

- **No change to the schedule for any card that is not due** (Anki: a filtered deck with "Reschedule" off). It is safe, but it throws away a real answer.
- **Only the normal FSRS result** (Anki: a filtered deck with "Reschedule" on). It has the two faults above.

## Sources

- Anki `rslib/src/tags/register.rs` (commit `fd8bcb4`): `canonify_tags`, `normalize_tag_name`. `rslib/src/tags/mod.rs`: `split_tags`, a space or U+3000 parts tags. banki parts them at any white space.
- Anki manual, "Searching" (commit `5e42c2c`): `tag:animal` also finds subtags such as `animal::mammal`.
- Anki `rslib/src/deckconfig/mod.rs`: `leech_threshold: 8`. Anki manual, "Leeches".
- Anki `rslib/src/card/mod.rs`, `set_flag`: the low three bits hold the flag.
- Anki manual, "Filtered decks", "Reviewing Ahead" and "Rescheduling": https://docs.ankiweb.net/filtered-decks.html
- Anki `rslib/src/revlog/mod.rs`: a `Filtered` row with ease factor 0 is a cram.
