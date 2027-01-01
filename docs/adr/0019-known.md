# Known: a card that needs no study

Decided 2027-01-01.

An imported deck has words that a person knows already. Without this, such a card takes a place of today's new cards and comes back several times.

- **What it does.** **I know this already**, in Review, makes the card a review card that is due in 180 days, as with Anki's "Set due date". The card leaves the run. The button shows with the answer, and before that K shows the answer: no blind "I know".
- **Why not pause it.** A paused card never comes back, and Progress counts it as paused. This card counts as **Known well** in Progress, and one check after half a year finds a word that was forgotten.
- **Why 180 days.** It is our choice, not a measured number. It is long enough to be out of the way.
- **The memory** is the one that Anki gives a card with that interval and no log (`memoryFromInterval`, ease 2.5): the stability is 180 days. A card that has a stronger memory or a later due time keeps it.
- **It is not a rating.** It does not count in Progress or on Done, and it takes no place of today's new cards.
- **The next new card comes in** for a new card that is known, in the same run. So 10 new cards a day are 10 cards to learn, also in a deck that starts with easy words. Undo takes it out again. A run of chosen cards ("Study these") brings in none.
- **Done** says "Next card due tomorrow." while new cards wait. Before, it named the next review only, and that is 180 days away when every card was known.
- **Undo** puts the old schedule back, as for a rating.
- **The log** gets a row of the kind `known`, rating 0, with the old schedule in `before`.
- **Sync** gives it again in its place in time, as a rating.
- **Export** writes a Manual row with an ease factor, which is Anki's "Set due date". After an import of that file the history says "Due date set by hand".
- **The phone app** does not have the button yet. The engine is shared, so it understands the row.
