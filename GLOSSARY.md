# banki

An offline flashcard app that takes in Anki decks with their progress and schedules reviews.

## Language

**Card**:
One thing to remember, with a front and a back. Two **Cards** made from the same Anki note are edited together.
_Avoid_: Note, fact

**Picture card**:
A **Card** that hides a part of a picture; each box of the picture is one **Card**. Anki calls it image occlusion.
_Avoid_: Mask card, occlusion

**Blank**:
The hidden words of a fill-the-blank card. Each number of blank is one **Card**. Anki calls it cloze deletion.
_Avoid_: Cloze (on screen), gap

**Paused**:
A **Card** kept in banki but out of **Review**. The Deck table shows "paused" in Next review. Anki calls it suspended.
_Avoid_: Suspended

**Star**:
A mark on one **Card** that you want to find again. Anki calls it a flag.
_Avoid_: Flag, bookmark

**Tag**:
A word on a **Card** to find it by. The **Cards** made from one note share their **Tags**. `::` makes levels, as in Anki.
_Avoid_: Label

**Often forgotten**:
A **Card** that was forgotten 8 times or more. Anki calls it a leech.
_Avoid_: Leech, hard card

**Study these**:
A **Review** of the **Cards** that the search and the filters show, due or not.
_Avoid_: Cram, filtered deck

**Deck**:
A named group of **Cards**. A **Deck** can hold **Sub-decks**; studying a **Deck** studies its **Sub-decks** too.
_Avoid_: Collection, set

**Sub-deck**:
A **Deck** inside another **Deck**, from Anki's `Parent::Child` names or made in banki.
_Avoid_: Child deck, folder

**Review**:
Seeing a **Card**'s front, showing its back, and giving it a **Rating**.
_Avoid_: Study session, quiz

**Rating**:
How well you knew a **Card**: Again, Hard, Good or Easy. It sets when the **Card** is **Due** next.
_Avoid_: Grade, ease, answer

**Due**:
A **Card** whose next **Review** is today or earlier.
_Avoid_: Scheduled, pending

**New card**:
A **Card** never reviewed. Each **Deck** lets in a set number of **New cards** a day.
_Avoid_: Unseen card, fresh card

**Study ahead**:
A **Review** of the cards that are due tomorrow, when a **Deck** is done for today. Anki calls it review ahead.
_Avoid_: Cram, extra study

**Cards left**:
**Due** and **New cards** still to review in this **Review** run of a **Deck**.
_Avoid_: Remaining, queue

**Login**:
A name and a password on the server that serves banki. Each **Login** has its own **Decks** there (ADR 0018).
_Avoid_: Account, profile

**Sync**:
Sends the changes of this device to the server and gets the changes of the other devices, so that each device of a **Login** has the same **Decks**.
_Avoid_: Cloud save, upload

**Backup**:
One file with every **Deck**, **Card**, its progress and media, that banki can restore. It is a SQLite file (ADR 0002).
_Avoid_: Export, sync
