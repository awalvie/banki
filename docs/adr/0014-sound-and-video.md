# Sound and video

Decided 2026-12-22 (issue #44). The web plays, records and adds sound. The phone app plays.

## Sound or video

Anki writes both as `[sound:name]`. Anki (ankitects/anki at fd8bcb46cefe) plays as audio only the endings `3gp flac m4a mp3 oga ogg opus spx wav` (`qt/aqt/sound.py`, `AUDIO_EXTENSIONS`, L87-L102). Every other ending is video (`VideoPlayer`, L126-L132).

banki shows a video box for `mp4 m4v webm mov ogv mkv avi mpg mpeg` and a sound button for all else. `aac` stays a sound, as before. An unknown ending gets a line, not a button.

A sound name can hold entities (`&amp;`). Anki decodes them (`rslib/src/card_rendering/writer.rs` L153-L155), and now banki does too.

## Play

- The play button is play and pause. One thing plays at a time.
- **Play sound automatically** (ADR 0012) and R play all sounds and videos of a side, one after the other. Each still has its own button. No new switch. The switch is on at first. A video never plays by itself with the switch off.
- R plays what the card has: its sounds, else the voice that reads. X changes the speed.
- One speed control (1, 0.75, 0.5) beside the buttons of a card with sound or video. The pitch is kept. It is stored on the device (`localStorage`), not in the backup.
- A video is a box with the size limit of a picture and one play and pause button. No browser controls, so it never goes to full screen. It shows under the text of its side, not at the place of its mark.
- The box shows the first frame. The video has a clear `poster`, so Android's WebView does not draw its grey play icon, and `#t=0.001` in its address, because a poster else hides the frame.
- A stored file is read only when its card shows.
- The content policy is unchanged: `media-src data: blob:` is enough.
- A type that the device cannot play gets one line. For a sound banki asks `canPlayType`. A video says so when it fails to load.

## Add

- The sound button of a field opens a box: **Record** and **Choose a file**. Paste and drop work as for pictures.
- At the start or end of a field a `[sound:]` mark is shown as a player with ×, not as text. A mark between words stays in the text.
- A chosen file keeps its name, as Anki does it (`rslib/src/media/files.rs`, `normalize_filename` L94-L133 and `add_data_to_folder_uniquely` L167-L217): signs that a system refuses go, lower case, 120 bytes, and the SHA-1 after the name when another file has that name. `..` and percent codes also go: banki would read such a name as another one.
- A recording is named `rec<seconds since 1970>`, as Anki names one (`qt/aqt/sound.py`, `encode_mp3`, L584-L587).
- The bytes are stored as they are, only when the card is saved, in the same transaction.
- **A file can be 10 MB at most.** A recording stops at 3 minutes.

## Record

`MediaRecorder`. No converter library. The first of these that the browser has:

| Type | File | Browsers |
|---|---|---|
| `audio/mp4;codecs=mp4a.40.2` (AAC) | `.m4a` | Safari, Chrome with an AAC encoder |
| `audio/ogg;codecs=opus` | `.ogg` | Firefox (`dom/media/MediaRecorder.cpp`) |
| `audio/mp4;codecs=opus` | `.m4a` | Chromium (checked in 159 on Linux: it has no AAC) |

- **Not WebM.** Anki takes a `.webm` file for a video.
- A browser with none of these records what it can, and banki writes it as WAV (22 kHz, mono).
- Safari records MP4 with AAC: <https://webkit.org/blog/11353/mediarecorder-api/>.
- Anki plays these with mpv. Opus in MP4 is the one to watch: an old iPhone may not play it.
- The microphone is asked for only on **Record**. It is let go at once on stop, cancel, close and when the page hides.
- On plain `http` a browser gives no microphone. banki says so and keeps **Choose a file**.

## Phone app

- The card face uses the web's code (`shell/card-media.tsx`, `shell/sound-player.ts`), with play by itself from the deck's option. The dialog that sets it comes with #47.
- A video crosses to the card face as a data URL. **Over 10 MB it is not sent**, and the card says so.
- No recording and no new permission.
