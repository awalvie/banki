"""Read banki's exported .apkg files with real Anki (the `anki` Python package) and print what Anki sees.

Run it with `just verify-export` (needs nix). It exports every fixture through banki's engine first.
Usage: verify_export.py FILE.apkg ...
An export of `templates.apkg` or `maths.apkg` is also compared with that fixture, and a difference fails the run: Anki must see
the same fields and templates, and render the same question and answer for each card.
An export after moves (`moved.*`) is compared with the deck of each card in banki, and a difference fails the run.
"""

import json
import re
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


SOURCES = Path(__file__).resolve().parent / "apkg"
COMPARED = ("templates", "maths")


def load(col, path):
    col.import_anki_package(
        ImportAnkiPackageRequest(
            package_path=str(path),
            options=ImportAnkiPackageOptions(with_scheduling=True, with_deck_configs=True),
        )
    )


def templated(col):
    """What each card is made of and what Anki renders for it, by note guid and card number."""
    out = {}
    for cid in col.find_cards(""):
        card = col.get_card(cid)
        note = card.note()
        kind = note.note_type()
        render = card.render_output()
        out[(note.guid, card.ord)] = (
            note.fields,
            [f["name"] for f in kind["flds"]],
            [(t["qfmt"], t["afmt"]) for t in kind["tmpls"]],
            kind["css"],
            render.question_text,
            render.answer_text,
        )
    return out


def compare_with_source(col, name):
    with tempfile.TemporaryDirectory() as tmp:
        source = Collection(f"{tmp}/collection.anki2")
        load(source, SOURCES / name)
        want, have = templated(source), templated(col)
        source.close()
    different = [key for key in want if have.get(key) != want[key]]
    if different:
        sys.exit(f"FAIL: {len(different)} of {len(want)} cards differ from {name}: {different}")
    print(f"same fields, templates and rendered sides as {name}: {len(want)} cards")


def compare_decks(col, path):
    """Each card is in the deck banki had it in (`moved.*.json` beside the package)."""
    want = sorted(map(tuple, json.loads(Path(path).with_suffix(".json").read_text())))
    have = []
    for cid in col.find_cards(""):
        card = col.get_card(cid)
        front = card.render_output().question_text
        have.append((re.sub(r"<style>.*?</style>|<[^>]+>|\[\[type:[^]]*\]\]", "", front, flags=re.S).strip(), col.decks.name(card.did)))
    have.sort()
    if have != want:
        sys.exit(f"FAIL: decks differ from banki.\nAnki:  {have}\nbanki: {want}")
    print(f"each card in the deck banki had it in: {len(want)} cards")


def check(path):
    with tempfile.TemporaryDirectory() as tmp:
        col = Collection(f"{tmp}/collection.anki2")
        load(col, path)
        kind = Path(path).name.split(".")[0]
        if kind in COMPARED:
            compare_with_source(col, f"{kind}.apkg")
        if kind == "moved":
            compare_decks(col, path)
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
