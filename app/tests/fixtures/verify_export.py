"""Read banki's exported .apkg files with real Anki (the `anki` Python package) and print what Anki sees.

Run it with `just verify-export` (needs nix). It exports every fixture through banki's engine first.
Usage: verify_export.py FILE.apkg ...
"""

import sys
import tempfile
import time
from pathlib import Path

from anki.collection import (
    Collection,
    ImportAnkiPackageOptions,
    ImportAnkiPackageRequest,
)


def day(col, due):
    """A review day as a calendar date, from Anki's own day count."""
    return time.strftime("%Y-%m-%d", time.localtime(time.time() + (due - col.sched.today) * 86400))


def check(path):
    with tempfile.TemporaryDirectory() as tmp:
        col = Collection(f"{tmp}/collection.anki2")
        col.import_anki_package(
            ImportAnkiPackageRequest(
                package_path=path,
                options=ImportAnkiPackageOptions(with_scheduling=True, with_deck_configs=True),
            )
        )
        decks = sorted(d.name for d in col.decks.all_names_and_ids() if d.name != "Default")
        cards = [col.get_card(c) for c in col.find_cards("")]
        types = sorted({col.get_note(c.nid).note_type()["name"] for c in cards})
        kinds = {0: "new", 1: "learn", 2: "review", 3: "relearn"}
        print(f"== {Path(path).name}")
        print(f"decks: {decks}")
        print(f"notes: {col.note_count()}  cards: {len(cards)}  revlog rows: {col.db.scalar('select count() from revlog')}")
        print(f"note types: {types}")
        for c in sorted(cards, key=lambda c: c.id):
            front = col.get_note(c.nid).fields[0][:24]
            due = day(col, c.due) if c.queue in (2, 3, -1) and c.type == 2 else ("-" if c.type == 0 else c.due)
            memory = c.memory_state
            fsrs = f" s={memory.stability:.2f} d={memory.difficulty:.2f}" if memory else ""
            print(f"  {front!r:28} {kinds[c.type]:7} queue={c.queue:2} ivl={c.ivl:3} due={due} reps={c.reps} lapses={c.lapses}{fsrs}")
        media = Path(col.media.dir())
        print(f"media: {sorted(p.name for p in media.iterdir())}")
        col.close()


for p in sys.argv[1:]:
    check(p)
