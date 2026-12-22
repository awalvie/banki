"""Read banki's exported .apkg files with real Anki (the `anki` Python package) and print what Anki sees.

Run it with `just verify-export` (needs nix). It exports every fixture through banki's engine first.
Usage: verify_export.py FILE.apkg ...
An export of `templates.apkg` or `maths.apkg` is also compared with that fixture, and a difference fails the run: Anki must see
the same fields and templates, and render the same question and answer for each card.
An export of cards made in banki (`made.*`) must hold Anki's own "Basic (and reversed card)" for the two-way note, show on
each card what banki shows, and carry the picture added in banki.
An export after study ahead (`ahead.*`) must hold the early review as Anki logs one.
An export of cards due around 4 am (`early.*`) must have each on banki's day.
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


def words(html):
    """What a side says and shows: its text and its pictures, without styles and tags."""
    pictures = re.findall(r'<img src="([^"]*)"', html)
    text = re.sub(r"<style>.*?</style>|<br>|<hr[^>]*>|<img[^>]*>", " ", html, flags=re.S)
    return (" ".join(text.split()), pictures)


def compare_made(col, path):
    """The cards made in banki: Anki's stock two-way type, the same sides, the picture."""
    want = json.loads(Path(path).with_suffix(".json").read_text())
    have = []
    for cid in col.find_cards(""):
        card = col.get_card(cid)
        render = card.render_output()
        question = words(render.question_text)
        # Anki's answer repeats the question above the line; banki shows the two apart.
        answer = words(re.split(r"<hr id=answer>", render.answer_text)[1])
        have.append((question, answer))
    expected = [(words(front), words(back)) for front, back in want["shown"]]
    if sorted(have) != sorted(expected):
        sys.exit(f"FAIL: sides differ from banki.\nAnki:  {have}\nbanki: {expected}")

    with tempfile.TemporaryDirectory() as tmp:
        fresh = Collection(f"{tmp}/collection.anki2")
        stock = fresh.models.by_name("Basic (and reversed card)")
        shape = lambda t: (t["originalStockKind"], [f["name"] for f in t["flds"]], [(x["qfmt"], x["afmt"]) for x in t["tmpls"]])
        two_way = [n for n in (col.get_note(i) for i in col.find_notes("")) if len(n.cards()) == 2]
        if len(two_way) != 1 or shape(two_way[0].note_type()) != shape(stock):
            sys.exit(f"FAIL: the two-way note is not Anki's Basic (and reversed card): {[shape(n.note_type()) for n in two_way]}")
        fresh.close()

    picture = Path(col.media.dir()) / want["picture"]
    if not picture.is_file() or picture.stat().st_size != want["bytes"]:
        sys.exit(f"FAIL: the picture {want['picture']} is not in Anki's media")
    empty = col.get_empty_cards()
    if empty.notes:
        sys.exit(f"FAIL: Anki finds empty cards: {empty.report}")
    print(f"two-way note as Anki's own type, the same sides, and the picture: {len(have)} cards")


def compare_ahead(col, path):
    """A review a day early: Anki counts it as a real answer (a filtered row with an ease factor), and the card is where banki put it."""
    days = json.loads(Path(path).with_suffix(".json").read_text())["days"]
    rows = col.db.all("select ease, type, factor from revlog")
    if rows != [[3, 3, 2500]]:
        sys.exit(f"FAIL: the early review is not a filtered row with an ease factor: {rows}")
    card = col.get_card(col.find_cards("")[0])
    if (card.type, card.queue, card.due - col.sched.today) != (2, 2, days):
        sys.exit(f"FAIL: the card is not due in {days} days: type={card.type} queue={card.queue} in {card.due - col.sched.today}")
    print(f"an early review as Anki's own filtered row, due in {days} days: 1 card")


def compare_early(col, path):
    """Cards due around 4 am: Anki has each on the day banki has it."""
    want = dict(json.loads(Path(path).with_suffix(".json").read_text()))
    have = {}
    for cid in col.find_cards(""):
        card = col.get_card(cid)
        have[card.note().fields[0]] = card.due - col.sched.today
    if have != want:
        sys.exit(f"FAIL: due days differ from banki.\nAnki:  {have}\nbanki: {want}")
    print(f"each card due on the day banki has it, also around 4 am: {len(want)} cards")


def compare_hidden(col, path):
    """Picture cards made in banki: Anki takes the note type as its own image occlusion, and finds each box."""
    want = json.loads(Path(path).with_suffix(".json").read_text())
    (nid,) = col.find_notes("")
    note = col.get_note(nid)
    kind = note.note_type()
    with tempfile.TemporaryDirectory() as tmp:
        fresh = Collection(f"{tmp}/collection.anki2")
        fresh.add_image_occlusion_notetype()
        stock = next(m for m in fresh.models.all() if m.get("originalStockKind") == 6)
        shape = lambda t: (t["originalStockKind"], t["type"], [(f["name"], f.get("tag"), f.get("preventDeletion")) for f in t["flds"]], [(x["qfmt"], x["afmt"]) for x in t["tmpls"]], t["css"])
        if shape(kind) != shape(stock):
            sys.exit(f"FAIL: not Anki's image occlusion type.\nbanki: {shape(kind)}\nAnki:  {shape(stock)}")
        fresh.close()
    got = col.get_image_occlusion_note(nid)
    boxes = sorted((o.ordinal, [s.shape for s in o.shapes]) for o in got.note.occlusions)
    if note.fields[0] != want["occlusions"] or boxes != [(1, ["rect"]), (2, ["rect"])] or not got.note.occlude_inactive:
        sys.exit(f"FAIL: Anki reads other boxes: {boxes} {note.fields[0]}")
    for cid in col.find_cards(""):
        card = col.get_card(cid)
        if f'class="cloze" data-ordinal="{card.ord + 1}" data-shape="rect"' not in card.render_output().question_text:
            sys.exit(f"FAIL: card {card.ord + 1} does not ask its box")
    if col.get_empty_cards().notes:
        sys.exit("FAIL: Anki finds empty cards")
    print("picture cards made in banki are Anki's own image occlusion: 2 cards")


def compare_blanks(col, path):
    """Fill-the-blank cards made in banki: Anki takes the note type as its Cloze type, one card per number."""
    (nid,) = col.find_notes("")
    note = col.get_note(nid)
    kind = note.note_type()
    with tempfile.TemporaryDirectory() as tmp:
        fresh = Collection(f"{tmp}/collection.anki2")
        stock = next(m for m in fresh.models.all() if m.get("originalStockKind") == 5)
        # A collection has its own "Cloze" already, so Anki adds "+" to the name of the one it takes in.
        shape = lambda t: (t["originalStockKind"], t["type"], t["name"].rstrip("+"), [(f["name"], f.get("tag")) for f in t["flds"]], [(x["qfmt"], x["afmt"]) for x in t["tmpls"]])
        if shape(kind) != shape(stock):
            sys.exit(f"FAIL: not Anki's Cloze type.\nbanki: {shape(kind)}\nAnki:  {shape(stock)}")
        fresh.close()
    want = json.loads(Path(path).with_suffix(".json").read_text())
    if note.fields != want["fields"]:
        sys.exit(f"FAIL: Anki reads other fields: {note.fields}")
    cards = [col.get_card(c) for c in col.find_cards("")]
    if sorted(c.ord for c in cards) != [0, 1] or col.get_empty_cards().notes:
        sys.exit("FAIL: not one card for each blank number")
    for card in cards:
        if 'class="cloze" data-cloze=' not in card.render_output().question_text:
            sys.exit(f"FAIL: card {card.ord + 1} hides nothing")
    print("fill-the-blank cards made in banki are Anki's own Cloze: 2 cards")


def check(path):
    with tempfile.TemporaryDirectory() as tmp:
        col = Collection(f"{tmp}/collection.anki2")
        load(col, path)
        kind = Path(path).name.split(".")[0]
        if kind in COMPARED:
            compare_with_source(col, f"{kind}.apkg")
        if kind == "moved":
            compare_decks(col, path)
        if kind == "made":
            compare_made(col, path)
        if kind == "hidden":
            compare_hidden(col, path)
        if kind == "blanks":
            compare_blanks(col, path)
        if kind == "ahead":
            compare_ahead(col, path)
        if kind == "early":
            compare_early(col, path)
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
