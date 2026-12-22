"""Build the .apkg test fixtures with real Anki code (the `anki` Python package).

Run it with `just fixtures` (needs nix). It writes to app/tests/fixtures/apkg/.
The clock is fixed with libfaketime, so the Rust core of Anki sees fake time too.
Every collection starts on CREATED. Reviews happen on days before EXPORT.
"""

import json
import os
import shutil
import struct
import sys
import tempfile
import time
import wave
import zlib
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

HERE = Path(__file__).resolve().parent
OUT = HERE / "apkg"
OSLO = ZoneInfo("Europe/Oslo")
CREATED = datetime(2026, 9, 1, 8, 0, tzinfo=timezone.utc)
EXPORT = datetime(2026, 12, 1, 10, 0, tzinfo=timezone.utc)
CLOCK_FILE = os.environ.get("FIXTURE_CLOCK_FILE")


def reexec_with_fake_clock():
    """Restart under libfaketime. The clock file is re-read on every call."""
    if CLOCK_FILE:
        return
    lib = os.environ["FAKETIME_LIB"]
    tmp = tempfile.mkdtemp(prefix="banki-clock-")
    env = dict(os.environ)
    env.update(
        LD_PRELOAD=lib,
        TZ="Europe/Oslo",
        FAKETIME_NO_CACHE="1",
        FIXTURE_CLOCK_FILE=f"{tmp}/clock",
        FAKETIME_TIMESTAMP_FILE=f"{tmp}/clock",
    )
    Path(env["FIXTURE_CLOCK_FILE"]).write_text(fmt_local(CREATED))
    os.execve(sys.executable, [sys.executable, *sys.argv], env)


def fmt_local(dt):
    return dt.astimezone(OSLO).strftime("%Y-%m-%d %H:%M:%S")


def set_clock(dt):
    """Freeze the clock at dt (UTC). Atomic write: libfaketime dies on a half file."""
    tmp = CLOCK_FILE + ".tmp"
    Path(tmp).write_text(fmt_local(dt))
    os.replace(tmp, CLOCK_FILE)
    assert abs(time.time() - dt.timestamp()) < 1, "fake clock is not active"


def days_before_export(n, hour=10):
    d = EXPORT - timedelta(days=n)
    return d.replace(hour=hour, minute=0)


reexec_with_fake_clock()

from anki.collection import (  # noqa: E402
    Collection,
    DeckIdLimit,
    ExportAnkiPackageOptions,
    ImportAnkiPackageOptions,
    ImportAnkiPackageRequest,
)
from anki.decks import DeckId  # noqa: E402
from anki.scheduler.v3 import CardAnswer  # noqa: E402

AGAIN, HARD, GOOD, EASY = (
    CardAnswer.AGAIN,
    CardAnswer.HARD,
    CardAnswer.GOOD,
    CardAnswer.EASY,
)

# Real sample words from docs/design/content.md, plus a few more.
WORDS = [
    ("huske", "to remember"),
    ("kanskje", "maybe"),
    ("selvfølgelig", "of course"),
    ("å glede seg til", "to look forward to"),
    ("vanskelig", "difficult"),
]
VERBS = [("å spise", "to eat"), ("å lese", "to read"), ("å bo", "to live")]
NOUNS = [("hus", "house"), ("bok", "book"), ("vann", "water")]

manifest = {}


class Work:
    """One scratch collection."""

    def __init__(self, name, fsrs=False, copy_of=None):
        set_clock(CREATED)
        self.name = name
        self.dir = tempfile.mkdtemp(prefix=f"banki-{name}-")
        path = os.path.join(self.dir, "collection.anki2")
        if copy_of:
            shutil.copy(copy_of, path)
        self.col = Collection(path)
        if copy_of:
            self.fsrs = fsrs
            return
        self.col.set_config("fsrs", fsrs)
        self.fsrs = fsrs
        # No learning steps: one "Good" on a new card makes it a review card.
        conf = self.col.decks.get_config(1)
        conf["new"]["delays"] = []
        conf["lapse"]["delays"] = []
        self.col.decks.update_config(conf)

    def deck(self, name):
        return self.col.decks.id(name)

    def note(self, model, fields, deck="Norsk ord", tags=()):
        m = self.col.models.by_name(model)
        n = self.col.new_note(m)
        for i, v in enumerate(fields):
            n.fields[i] = v
        n.tags = list(tags)
        self.col.add_note(n, self.deck(deck))
        return n

    def basic(self, pairs, deck="Norsk ord"):
        return [self.note("Basic", [f, b], deck) for f, b in pairs]

    def review(self, card_id, steps):
        """steps: list of (days_before_export, rating)."""
        for days, rating in steps:
            set_clock(days_before_export(days))
            card = self.col.get_card(card_id)
            card.start_timer()
            states = self.col._backend.get_scheduling_states(card.id)
            ans = self.col.sched.build_answer(card=card, states=states, rating=rating)
            self.col.sched.answer_card(ans)

    def export(self, filename, *, legacy=False, scheduling=True, deck=None, colpkg=False):
        set_clock(EXPORT)
        path = str(OUT / filename)
        if colpkg:
            self.record(filename, legacy, scheduling, source=self.col)
        if colpkg:
            self.col.export_collection_package(path, include_media=True, legacy=legacy)
            self.col.reopen()  # a full export closes the collection
        else:
            limit = DeckIdLimit(DeckId(self.deck(deck))) if deck else None
            opts = ExportAnkiPackageOptions(
                with_scheduling=scheduling,
                with_deck_configs=True,
                with_media=True,
                legacy=legacy,
            )
            self.col.export_anki_package(out_path=path, options=opts, limit=limit)
            self.record(filename, legacy, scheduling)

    def record(self, filename, legacy, scheduling, source=None):
        """Write what real Anki sees in each card. Due is days from EXPORT.

        For an .apkg we import the file into a fresh Anki collection and read that,
        so the numbers are what Anki itself makes of the file. A .colpkg is read
        from the source collection (Anki would replace a collection with it).
        """
        if source is None:
            fresh = Work("check")
            req = ImportAnkiPackageRequest(
                package_path=str(OUT / filename),
                options=ImportAnkiPackageOptions(
                    with_scheduling=True, with_deck_configs=True
                ),
            )
            set_clock(EXPORT)
            fresh.col.import_anki_package(req)
            source = fresh.col
        cards = dump_cards(source, scheduling)
        if source is not self.col:
            fresh.close()
        manifest[filename] = {
            "format": "legacy (anki21)" if legacy else "new (anki21b)",
            "withScheduling": scheduling,
            "exportedAt": EXPORT.isoformat(),
            "collectionCreated": CREATED.isoformat(),
            "cards": cards,
        }

    def close(self):
        self.col.close()
        shutil.rmtree(self.dir, ignore_errors=True)


def dump_cards(col, scheduling):
    today = col.sched.today
    cards = []
    for cid in col.find_cards(""):
        c = col.get_card(cid)
        note = c.note()
        item = {
            "front": note.fields[0].replace("\x1f", " | "),
            "deck": col.decks.name(c.odid or c.did),
            "ord": c.ord,
            "type": c.type,
            "queue": c.queue,
            "ivl": c.ivl,
            "reps": c.reps,
            "lapses": c.lapses,
        }
        if c.odid:
            item["inFilteredDeck"] = col.decks.name(c.did)
        real_due = c.odue if c.odid else c.due
        if c.type in (2, 3) or (c.type == 1 and c.queue == 3):
            item["dueInDays"] = real_due - today
        elif c.type == 1 and c.queue == 1:
            item["dueSecondsFromExport"] = real_due - int(EXPORT.timestamp())
        elif c.type == 0:
            item["newPosition"] = real_due
        if c.memory_state and scheduling:
            item["s"] = round(c.memory_state.stability, 4)
            item["d"] = round(c.memory_state.difficulty, 4)
        cards.append(item)
    cards.sort(key=lambda i: (i["deck"], i["front"], i["ord"]))
    return cards


def png(path, w=64, h=48, rgb=(200, 120, 60)):
    """Write a plain PNG with the stdlib."""
    row = b"\x00" + bytes(rgb) * w
    raw = row * h

    def chunk(tag, data):
        body = tag + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body))

    data = b"\x89PNG\r\n\x1a\n"
    data += chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
    data += chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")
    Path(path).write_bytes(data)


def wav(path):
    """A 0.2 s quiet tone."""
    with wave.open(str(path), "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(8000)
        f.writeframes(b"".join(struct.pack("<h", 800 if (i // 20) % 2 else -800) for i in range(1600)))


def first_card(work, note):
    return note.card_ids()[0]


# ---------------------------------------------------------------------------
# Builders
# ---------------------------------------------------------------------------


def history_basic(w, notes):
    """SM-2 history shared by several fixtures."""
    huske, kanskje, selv, glede, vansk = notes
    w.review(first_card(w, huske), [(21, GOOD), (19, GOOD), (8, GOOD)])
    w.review(first_card(w, kanskje), [(10, GOOD)])
    w.review(first_card(w, selv), [(15, GOOD), (14, AGAIN)])  # a lapse
    # glede and vansk stay new


def build_basic():
    w = Work("basic")
    notes = w.basic(WORDS)
    history_basic(w, notes)
    w.export("basic-new.apkg")
    w.export("basic-legacy.apkg", legacy=True)
    w.export("basic-no-scheduling.apkg", scheduling=False)
    w.close()


def build_sm2():
    w = Work("sm2")
    notes = w.basic(WORDS)
    c = [first_card(w, n) for n in notes]
    w.review(c[0], [(40, GOOD), (38, GOOD), (30, EASY), (12, GOOD)])
    w.review(c[1], [(30, HARD), (28, GOOD), (20, AGAIN), (19, GOOD)])
    w.review(c[2], [(5, EASY)])
    w.review(c[3], [(3, GOOD)])
    # c[4] stays new
    w.export("sm2-new.apkg")
    w.close()


def build_fsrs():
    w = Work("fsrs", fsrs=True)
    notes = w.basic(WORDS)
    c = [first_card(w, n) for n in notes]
    w.review(c[0], [(40, GOOD), (36, GOOD), (24, GOOD), (9, GOOD)])
    w.review(c[1], [(30, HARD), (27, GOOD), (20, AGAIN), (19, GOOD)])
    w.review(c[2], [(12, EASY)])
    w.review(c[3], [(3, GOOD)])
    w.export("fsrs-new.apkg")
    w.export("fsrs-legacy.apkg", legacy=True)
    w.close()


def build_cloze():
    w = Work("cloze")
    w.note("Cloze", ["Jeg {{c1::gleder}} meg {{c2::til}} ferien.", "to look forward to"])
    w.note("Cloze", ["{{c1::Kanskje}} kommer han i morgen.", "maybe"])
    n = w.col.find_notes("")[0]
    w.review(w.col.get_note(n).card_ids()[0], [(6, GOOD)])
    w.export("cloze.apkg")
    w.close()


def build_note_types():
    w = Work("types")
    w.note("Basic (and reversed card)", ["huske", "to remember"])
    w.note("Basic (and reversed card)", ["vanskelig", "difficult"])
    typed = [
        w.note("Basic (type in the answer)", ["to remember (type it)", "huske"]),
        w.note("Basic (type in the answer)", ["difficult (type it)", "vanskelig"]),
    ]
    w.review(typed[0].card_ids()[0], [(7, GOOD)])
    w.export("reversed-and-typein.apkg")
    w.close()


def build_image_occlusion():
    w = Work("io")
    img = Path(w.dir) / "kart.png"
    png(img, 120, 80)
    try:
        w.col.add_image_occlusion_notetype()
        mid = w.col.models.by_name("Image Occlusion")["id"]
        w.col.add_image_occlusion_note(
            mid,
            str(img),
            "{{c1::image-occlusion:rect:left=.1:top=.1:width=.3:height=.3:oi=1}}"
            "{{c2::image-occlusion:rect:left=.5:top=.5:width=.3:height=.3:oi=1}}",
            "Norge",
            "",
            [],
        )
        w.export("image-occlusion.apkg")
        print("image occlusion: made")
    except Exception as e:  # noqa: BLE001
        print("image occlusion: SKIPPED:", e)
    w.close()


def build_cannot_show():
    """Two cards that run a script, so banki can show none of the file. For the walk and the screen shots."""
    w = Work("cannot-show")
    models = w.col.models
    m = models.new("Scripted")
    for field in ("Front", "Back"):
        models.add_field(m, models.new_field(field))
    t = models.new_template("Card 1")
    t["qfmt"], t["afmt"] = "{{Front}}<script>document.title = 1</script>", "{{Back}}"
    models.add_template(m, t)
    models.add_dict(m)
    w.note("Scripted", ["skrift", "script"], deck="Default")
    w.note("Scripted", ["kart", "map"], deck="Default")
    w.export("cannot-show.apkg")
    del manifest["cannot-show.apkg"]
    w.close()


def build_media():
    w = Work("media")
    media = Path(w.dir) / "m"
    media.mkdir()
    png(media / "hus.png")
    wav(media / "huske.wav")
    w.col.media.add_file(str(media / "hus.png"))
    w.col.media.add_file(str(media / "huske.wav"))
    w.note("Basic", ['hus<br><img src="hus.png">', "house"])
    w.note("Basic", ["huske", "to remember [sound:huske.wav]"])
    w.note("Basic", ['bok<br><img src="mangler.png">', "book"])  # file does not exist
    w.export("media.apkg")
    w.close()


def build_subdecks():
    w = Work("subdecks")
    w.basic(VERBS, "Norsk::Verb")
    w.basic(NOUNS, "Norsk::Substantiv")
    w.export("subdecks.apkg", deck="Norsk")
    w.close()


def build_states():
    """Suspended card, filtered-deck card, and a .colpkg of the whole collection."""
    w = Work("states")
    notes = w.basic(WORDS)
    history_basic(w, notes)
    huske, kanskje = first_card(w, notes[0]), first_card(w, notes[1])
    # Suspended: a review card, so its due date must survive.
    w.col.sched.suspend_cards([huske])
    # Filtered deck holds `kanskje`.
    set_clock(days_before_export(2))
    fd = w.col.sched.get_or_create_filtered_deck(DeckId(0))
    fd.name = "Øving"
    fd.allow_empty = True
    term = fd.config.search_terms[0]
    term.search = f"cid:{kanskje}"
    term.limit = 10
    fd.config.reschedule = True
    w.col.sched.add_or_update_filtered_deck(fd)
    w.export("suspended.apkg")
    w.export("collection.colpkg", colpkg=True)
    w.export("collection-legacy.colpkg", colpkg=True, legacy=True)
    w.close()


def build_reimport():
    """Two exports of the same deck: same note GUIDs, same note type ids.

    Both start from one saved copy of a fresh deck. v1 is studied more on
    `huske`. v2 has OLDER progress on `huske`, changes the text of `kanskje`
    (newer mod time) and studies `selvfølgelig`.
    """
    base = Work("reimport-base")
    base.basic(WORDS)
    base.col.close()
    base_file = os.path.join(base.dir, "collection.anki2")
    for tag in ("v1", "v2"):
        w = Work(f"reimport-{tag}", copy_of=base_file)
        notes = [w.col.get_note(i) for i in sorted(w.col.find_notes(""))]
        c = [n.card_ids()[0] for n in notes]
        if tag == "v1":
            w.review(c[0], [(25, GOOD), (20, GOOD), (9, GOOD)])
            w.review(c[1], [(10, GOOD)])
        else:
            w.review(c[0], [(25, GOOD)])  # older progress than v1
            w.review(c[1], [(10, GOOD)])
            w.review(c[2], [(2, GOOD)])
            set_clock(days_before_export(1))
            note = w.col.get_note(notes[1].id)
            note.fields[1] = "perhaps"  # changed text, newer mod time
            w.col.update_note(note)
        w.export(f"reimport-{tag}.apkg")
        w.close()
    shutil.rmtree(base.dir, ignore_errors=True)


def build_resched():
    """One deck exported twice, to test "Update it". Same notes, same review log.

    v2 is v1 after a day in Anki with no review: `å glede seg til` is moved to another
    deck and gets a flag (the move changes its `mod`, and no schedule), `kanskje`
    is reset (Forget) and `selvfølgelig` gets a new due date (Set due date).
    Anki logs a manual row for the last two.
    """
    w = Work("resched")
    notes = w.basic(WORDS)
    history_basic(w, notes)
    kanskje, selv, glede = (first_card(w, n) for n in notes[1:4])
    w.review(glede, [(6, GOOD)])
    w.export("resched-v1.apkg")
    set_clock(days_before_export(1))
    w.col.set_deck([glede], w.deck("Flyttet"))
    w.col.set_user_flag_for_cards(1, [glede])
    w.col.sched.schedule_cards_as_new([kanskje])
    w.col.sched.set_due_date([selv], "30")
    w.export("resched-v2.apkg")
    w.close()


def build_moved():
    """One deck, then the same notes after a tidy-up in Anki: one card of "Verb"
    moved to a new deck "Adjektiv", and two new cards added to "Adjektiv".
    """
    w = Work("moved")
    verbs = w.basic(VERBS, "Verb")
    w.export("moved-v1.apkg")
    w.col.set_deck([first_card(w, verbs[0])], w.deck("Adjektiv"))
    w.basic([("stor", "big"), ("liten", "small")], "Adjektiv")
    w.export("moved-v2.apkg")
    w.close()


def build_same_guid():
    """Two notes with one guid, which Anki itself never makes."""
    w = Work("same-guid")
    first, second = w.basic(VERBS[:2])
    second.guid = first.guid
    w.col.update_note(second)
    w.export("same-guid.apkg")
    w.close()


def framed_png(path, w, h):
    """A plain picture with a dark frame, so a cut edge shows."""

    def pixel(x, y):
        edge = x < 16 or y < 16 or x >= w - 16 or y >= h - 16
        return (21, 50, 58) if edge else (79, 163, 155) if (x // 100 + y // 100) % 2 else (191, 224, 220)

    raw = b"".join(b"\x00" + bytes(c for x in range(w) for c in pixel(x, y)) for y in range(h))

    def chunk(tag, data):
        body = tag + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body))

    data = b"\x89PNG\r\n\x1a\n"
    data += chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
    data += chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")
    Path(path).write_bytes(data)


def build_hard():
    """Cards that are hard to fit on a screen. Review shows them in this order."""
    w = Work("hard")
    img = Path(w.dir) / "wide.png"
    framed_png(img, 1200, 700)
    w.col.media.add_file(str(img))
    deck = "Hard cards"
    wall = (
        "Gram-negative bacteria have a thin peptidoglycan layer between an inner cytoplasmic "
        "membrane and an outer membrane that contains lipopolysaccharide. "
    )
    positive = (
        "Gram-positive bacteria have a thick peptidoglycan layer with teichoic acids "
        "and no outer membrane. "
    )
    code = (
        "<pre><code>func Copy(dst Writer, src Reader) (written int64, err error) {\n"
        "\treturn copyBuffer(dst, src, nil)\n}\n\n"
        "// CopyN copies n bytes (or until an error) from src to dst.\n"
        "func CopyN(dst Writer, src Reader, n int64) (written int64, err error)</code></pre>"
    )
    w.note(
        "Basic",
        [
            "What is the difference between Gram-negative and Gram-positive cell walls?",
            f"<div>{wall}</div><div><br></div><div>{positive}</div><div><br></div><div>{wall}{positive}</div>",
        ],
        deck,
    )
    w.note("Basic", [f"{wall}{positive}{wall}{positive}{wall}Which of the two is described first?", "Gram-negative"], deck)
    w.note("Basic", ['Which organ is this?<br><img src="wide.png">', 'The liver.<br><img src="wide.png">'], deck)
    w.note("Basic", ["What does io.Copy look like in Go?", code], deck)
    w.note("Basic", ["Name the three layers of the skin", "<ul><li>Epidermis</li><li>Dermis</li><li>Subcutaneous tissue</li></ul>"], deck)
    w.note(
        "Basic",
        [
            "What is each layer of the skin made of?",
            "<table><tr><th>Layer</th><th>Made of</th></tr><tr><td>Epidermis</td><td>epithelium</td></tr>"
            "<tr><td>Dermis</td><td>connective tissue</td></tr><tr><td>Subcutis</td><td>fat</td></tr></table>",
        ],
        deck,
    )
    w.note("Basic", ["Donaudampfschifffahrtsgesellschaftskapitän", "A captain of the Danube Steamboat Shipping Company"], deck)
    w.note(
        "Cloze",
        [
            "The {{c1::mitochondrion}} makes most of the ATP in a cell by oxidative phosphorylation across "
            "its inner membrane, which is folded into cristae.",
            "The folds give the membrane more area.",
        ],
        deck,
    )
    w.export("hard.apkg")
    w.close()


def build_templates():
    """Note types whose templates are not "field 1, then field 2" (issue #29). The manifest also keeps the
    question and answer Anki itself renders for each card, to compare banki with.
    """
    w = Work("templates")

    def note_type(name, fields, templates, cloze=False):
        models = w.col.models
        m = models.new(name)
        if cloze:
            m["type"] = 1
        for field in fields:
            models.add_field(m, models.new_field(field))
        for i, (front, back) in enumerate(templates):
            t = models.new_template(f"Card {i + 1}")
            t["qfmt"], t["afmt"] = front, back
            models.add_template(m, t)
        models.add_dict(m)

    answer = "{{FrontSide}}\n\n<hr id=answer>\n\n"
    note_type("Meaning first", ["Word", "Meaning"], [("{{Meaning}}", answer + "{{Word}}")])
    note_type(
        "Basic with id",
        ["Id", "Front", "Back", "Example"],
        [("<div class=big>{{Front}}</div>", answer + "{{Back}}{{#Example}}<p><i>{{Example}}</i></p>{{/Example}}")],
    )
    note_type(
        "Filters",
        ["Reading", "Meaning", "Note", "Clue"],
        [
            (
                "<!-- the word {{Gone}} -->{{kanji:Reading}}{{#Clue}}<br>{{hint:Clue}}{{/Clue}}",
                answer + "{{furigana:Reading}}<br>{{kana:Reading}}<br>{{text:Meaning}}{{^Note}}<br>no note{{/Note}}{{Note}}",
            )
        ],
    )
    note_type("Typed", ["Question", "Answer"], [("{{Question}}\n{{type:Answer}}", "{{Question}}\n<hr id=answer>\n{{type:Answer}}")])
    note_type("Scripted", ["Front", "Back"], [("{{Front}}<script>document.title = 1</script>", answer + "{{Back}}")])
    note_type("Two ways", ["Front", "Back", "Extra"], [("{{Front}}", answer + "{{Back}}"), ("{{Extra}}", answer + "{{Front}}")])
    note_type(
        "Cloze with header",
        ["Header", "Text", "Extra"],
        [("{{Header}}<br>{{cloze:Text}}", "{{Header}}<br>{{cloze:Text}}<br>{{Extra}}")],
        cloze=True,
    )

    note_type("Capital", ["Country", "Capital"], [("Capital of {{Country}}?", answer + "{{Capital}}")])
    note_type(
        "Flag",
        ["Flag", "Country"],
        [('<div class=head>Geography</div><div style="color: teal">Flag of <b>{{Country}}</b>?</div>', answer + "{{Flag}}")],
    )
    w.note("Capital", ["Norway", "Oslo"])
    w.note("Flag", ["red, white and blue", "Norway"])
    w.note("Meaning first", ["hund", "dog"])
    w.note("Basic with id", ["0001", "katt", "cat", "En katt sover"])
    w.note("Filters", ["日本語[にほんご] を 話[はな]す", "to <b>speak</b> Japanese", "", "a language"])
    w.note("Typed", ["to remember (typed)", "huske"])
    w.note("Scripted", ["skrift", "script"], deck="Default")
    w.note("Basic", [r"\(x^2\)", "x squared"])
    w.note("Basic", ["pi", "[latex]\\pi[/latex]"])
    two = w.note("Two ways", ["bil", "car", "a vehicle"])
    w.note("Cloze with header", ["Verb", "Jeg {{c1::leser}} en bok.", "to read"])
    # Card 2 of "Two ways" loses its front after it is made. Anki keeps the card until "Empty Cards".
    two.fields[2] = ""
    w.col.update_note(two)
    rendered = []
    for cid in sorted(w.col.find_cards("")):
        c = w.col.get_card(cid)
        render = c.render_output()
        rendered.append(
            {
                "type": c.note_type()["name"],
                "ord": c.ord,
                "question": render.question_text,
                "answer": render.answer_text,
            }
        )
    w.export("templates.apkg")
    manifest["templates.apkg"]["rendered"] = rendered
    w.close()


def build_maths():
    """Maths as decks write it (issue #37). Anki keeps the source; MathJax draws it at review time, so the
    manifest keeps the question and answer Anki renders, with the source still in them.
    """
    w = Work("maths")
    m = w.col.models.new("Formula")
    for field in ("Name", "Formula"):
        w.col.models.add_field(m, w.col.models.new_field(field))
    t = w.col.models.new_template("Card 1")
    t["qfmt"], t["afmt"] = "{{Name}}", "{{FrontSide}}\n\n<hr id=answer>\n\n\\[{{Formula}}\\]"
    w.col.models.add_template(m, t)
    w.col.models.add_dict(m)

    def basic(front, back):
        w.note("Basic", [front, back], "Maths")

    # The order is the order of review; app/tests/walk.mjs counts on it.
    basic(r"Area of a circle with radius \(r\)?", r"\(A = \pi r^2\)")
    basic(
        r"Expand \((a+b)^6\)",
        r"\[(a+b)^6 = a^6 + 6a^5b + 15a^4b^2 + 20a^3b^3 + 15a^2b^4 + 6ab^5 + b^6\]",
    )
    w.note("Cloze", [r"Euler: \(e^{i\pi} + {{c1::1}} = {{c2::0}}\)", "Five constants"], "Maths")
    basic("Water from hydrogen and oxygen?", r"\(\ce{2H2 + O2 -> 2H2O}\)")
    basic(r"Sum of 1 to \(n\)?", r"[latex]\begin{displaymath}\sum_{k=1}^{n} k = \frac{n(n+1)}{2}\end{displaymath}[/latex]")
    basic("Roots of [$]ax^2 + bx + c = 0[/$]?", r"[$$]x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}[/$$]")
    basic(
        "When are there two real roots?",
        '<anki-mathjax block="true">b^2 - 4ac &gt; 0<br></anki-mathjax>',
    )
    w.note("Formula", ["Pythagoras", "a^2 + b^2 = c^2"], "Maths")
    basic("A drawing in LaTeX", r"[latex]\begin{tikzpicture}\draw (0,0) circle (1);\end{tikzpicture}[/latex]")
    rendered = []
    for cid in sorted(w.col.find_cards("")):
        c = w.col.get_card(cid)
        render = c.render_output()
        rendered.append({"type": c.note_type()["name"], "ord": c.ord, "question": render.question_text, "answer": render.answer_text})
    w.export("maths.apkg")
    manifest["maths.apkg"]["rendered"] = rendered
    w.close()


def build_many_decks():
    """A big collection (issue #25): 31 decks with long names, one of them with 1,147 cards due, and two cards
    that banki cannot show.
    """
    w = Work("many-decks")
    # 31 x 37 = 1,147 products, all due on the day of the export.
    big = "Arithmetic in your head: every product from 1 × 1 up to 31 × 37"
    for a in range(1, 32):
        w.basic([(f"{a} × {b}", str(a * b)) for b in range(1, 38)], big)
    w.col.sched.set_due_date(list(w.col.find_cards("")), "0")
    subjects = {
        "Human anatomy and physiology, second year": [
            "Upper limb: muscles, nerves and blood supply",
            "Lower limb: muscles, nerves and blood supply",
            "Thorax: heart, lungs and the great vessels",
            "Abdomen: the organs and their peritoneal folds",
            "Pelvis and perineum",
            "Head and neck: the twelve cranial nerves",
            "Neuroanatomy: tracts of the spinal cord",
            "Histology of the four basic tissue types",
        ],
        "Norwegian for people who have moved here (B1 to B2)": [
            "Everyday verbs and how they bend in the past tense",
            "At the doctor, the pharmacy and the dentist",
            "Work life: meetings, contracts and holidays",
            "Housing: renting, buying and talking to neighbours",
            "Weather, seasons and what to wear outdoors",
            "Idioms that make no sense when translated word for word",
        ],
        "World geography": [
            "Capitals of Africa",
            "Capitals of Asia and Oceania",
            "Capitals of Europe, including the small states",
            "Capitals of North, Central and South America",
            "Flags that are easy to mix up with each other",
            "Rivers and the seas they end in",
            "Mountain ranges",
        ],
        "Programming languages and the standard libraries I keep looking up": [
            "Go: io, bufio and strings",
            "Go: context, sync and channels",
            "TypeScript: utility types and narrowing",
            "SQL: window functions and query plans",
        ],
        "Music theory": [
            "Intervals and their inversions",
            "Key signatures around the circle of fifths",
            "Seventh chords",
        ],
    }
    count = 0
    for top, subs in subjects.items():
        for sub in subs:
            count += 1
            w.basic([(f"{sub}: card {i}", f"answer {i}") for i in (1, 2, 3)], f"{top}::{sub}")
    # First in Anki's list order, with one card: the walk finishes it to see Done with a long name.
    w.basic([("Which drug class ends in -olol?", "Beta blockers")], "Advanced cardiovascular pharmacology: mechanisms, doses, interactions and contraindications (final exam)")
    w.note("Basic", ["A circle, drawn in LaTeX", r"[latex]\begin{tikzpicture}\draw (0,0) circle (1);\end{tikzpicture}[/latex]"], "Donaudampfschifffahrtsgesellschaftskapitänswitwenrentenversicherung")
    w.note("Basic", ["A line, drawn in LaTeX", r"[latex]\begin{tikzpicture}\draw (0,0) -- (1,1);\end{tikzpicture}[/latex]"], "Donaudampfschifffahrtsgesellschaftskapitänswitwenrentenversicherung")
    w.basic([("Danube", "Donau")], "Donaudampfschifffahrtsgesellschaftskapitänswitwenrentenversicherung")
    assert count + 3 == 31, count
    w.export("many-decks.apkg")
    del manifest["many-decks.apkg"]  # for the walk only: too many cards to list in the manifest
    w.close()


def build_bad_files():
    (OUT / "not-a-deck.txt").write_text("This is a text file, not an Anki deck.\n")
    data = (OUT / "basic-new.apkg").read_bytes()
    (OUT / "cut-off.apkg").write_bytes(data[: len(data) // 2])
    manifest["not-a-deck.txt"] = {"note": "plain text"}
    manifest["cut-off.apkg"] = {"note": "first half of basic-new.apkg"}


def main():
    """With names (`just fixtures hard`), rebuild only those and leave the other files as they are."""
    only = sys.argv[1:]
    if only:
        manifest.update(json.loads((OUT / "manifest.json").read_text()))
    else:
        if OUT.exists():
            shutil.rmtree(OUT)
        OUT.mkdir(parents=True)
    builders = (
        build_basic,
        build_sm2,
        build_fsrs,
        build_cloze,
        build_note_types,
        build_image_occlusion,
        build_cannot_show,
        build_media,
        build_subdecks,
        build_states,
        build_reimport,
        build_resched,
        build_moved,
        build_same_guid,
        build_hard,
        build_templates,
        build_maths,
        build_many_decks,
        build_bad_files,
    )
    for build in builders:
        if not only or build.__name__.removeprefix("build_") in only:
            build()
    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=1, ensure_ascii=False) + "\n")
    print("done:", len(manifest), "entries")


main()
