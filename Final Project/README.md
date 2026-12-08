# Final Project

**Team:** Rohil Saraf, Yuxuan Wang (yw2946), Max Corkran (mc3223), Xie Li (xl2323)

**Project name: Glove Band**

---

## 1. Team & Work Distribution

| Person               | Hardware (one glove each)                            | Software (shared piece)                                                                   |
| :------------------- | :--------------------------------------------------- | :---------------------------------------------------------------------------------------- |
| Rohil Saraf          | Melody glove — sensors, wiring, Pi 5 + MCP3008 setup | Tap-detection/signal processing (reading the MCP3008, debouncing, per-finger calibration) |
| Yuxuan Wang (yw2946) | Chord glove — sensors, wiring, Pi 5 + MCP3008 setup  | Networking layer (host hotspot, Pi→host message protocol, latency testing)                |
| Max Corkran (mc3223) | Drum glove — sensors, wiring, Pi 5 + MCP3008 setup   | Sound engine (audio playback, instrument sound mapping, latency tuning)                   |
| Xie Li (xl2323)      | Sensor calibration/QA across all three gloves        | On-screen note/rhythm guide (the display that shows which finger to tap and when)         |

Everyone builds one piece of hardware and owns one piece of shared software, so no one person ends up doing only wiring or only code. We'll keep this table updated as work actually gets distributed and note any rebalancing in the reflections section.

---

## 2. Big Idea

**Glove Band** turns three gloves into three different instruments — melody, chord, and drums (rhythm). Each glove has a force-sensitive resistor (FSR) on every fingertip. A Raspberry Pi 5 worn on the forearm (with an MCP3008 ADC on a proto HAT) reads that glove's five fingers and sends tap events over Wi-Fi to a `server.py` running on a host laptop. The host runs a browser-based rhythm game (`static/index.html` + `game.js`): notes scroll down a highway toward a line, each glove's finger boxes light up as the player taps, and every tap is judged **PERFECT / GREAT / GOOD / MISS** against the beat. At the end of a song each player and the whole band get a letter rank (S/A/B/C/D) plus combo-based bonuses like FULL COMBO.

Any part (melody, chords, drums) can be played by a connected glove, by keyboard (`Q W E R T` / `A S D F G` / `Z X C V B`, thumb → pinky), or set to AUTO so the computer plays it — so the game is playable and testable even before all three gloves are wired up. There's also a "bring your own song" mode: load any MP3/M4A/WAV, record a note chart by tapping along on gloves or keyboard, and play it back; a full ready-made chart ("Legends Never Die") ships with the project alongside a few original songs in `static/songs.js`.

This replaces our original "Drum on Any Surface" concept (webcam + surface-tracking gloves). We moved away from computer-vision surface detection because it added occlusion and calibration risk without adding to the core interaction; fingertip sensing alone is enough to know which finger is tapping and how hard.

---

## 3. Project Timeline

- **Done (Nov 16–18 working sessions):** Settled on the final design after iterating through several versions (webcam+gloves → wired single-host → one Pi per glove → Pi-per-glove with laptop as host). Priced and identified parts.
- **Done (ahead of schedule):** The host-side software is built and working — `server.py` (relays glove taps over WebSocket to the browser), the full game UI (note highway, scoring, ranking, keyboard/AUTO fallback per part), `pi_client.py` (reads the 5 finger sensors via MCP3008 and sends taps, with a `--mock` mode for testing without hardware at all), and a ready-made song + chart. This means the game is already playable end-to-end on keyboard/AUTO, de-risking the software side well before the check-off.
- **By functional check-off (week of Dec 1):** Get **one real glove** talking to the server — FSR taps read through the MCP3008 on a breadboard, sent over Wi-Fi, correct note judged and sound played with low enough latency to feel responsive (<30ms target, tunable via the glove-delay setting). This is the "hard part everything depends on," and since the game software already works, it's purely a hardware/wiring/calibration task now.
- **Dec 1–7:** Build out the remaining two gloves, move each from breadboard to soldered proto HAT, get all three Pis connecting to the server reliably over Wi-Fi, calibrate tap thresholds per player.
- **Dec 7 (final presentations):** Live demo
- **Dec 7–14:** User testing with non-team participants, iterate based on what we learn (timing tolerance, comfort, false triggers), finish documentation and video.

---

## 4. Parts to Acquire

| Part                                    | Qty                       | Notes                                                                                                                        |
| :-------------------------------------- | :------------------------ | :--------------------------------------------------------------------------------------------------------------------------- |
| Raspberry Pi 5                          | 3                         | Already have these                                                                                                           |
| MCP3008 ADC chip (+ DIP-16 socket)      | 3 (+1 spare)              | Pi 5 has no analog input, needed to read the FSRs                                                                            |
| Proto HAT (40-pin, full-size Pi)        | 3                         | One per Pi, holds the MCP3008 + resistors, solders onto the GPIO header                                                      |
| Force-sensitive resistor (FSR 402, ½")  | 15 (+5 spares)            | One per fingertip per glove, 3 gloves × 5 fingers                                                                            |
| 10kΩ resistors                          | 15 (+spares)              | One per finger channel, pull-down to ground                                                                                  |
| Thin fitted gloves                      | 3 (2 sizes on hand)       | Base for mounting sensors                                                                                                    |
| Hookup wire, heat-shrink, thread/Velcro | 1 set                     | Wiring fingertip sensors to the HAT, mounting Pi to forearm strap                                                            |
| Forearm strap/armband                   | 3                         | Holds the Pi + power bank on each player's arm                                                                               |
| USB-C power bank (5V/3A)                | 3                         | Powers each worn Pi                                                                                                          |
| microSD card                            | 3 (if not already set up) | Per Pi, if not already imaged                                                                                                |
| Host computer                           | 1 (existing laptop)       | Runs the display, sound engine, and receives Wi-Fi taps — no separate speaker needed, laptop speakers are enough for testing |

Estimated total: ~$250–300 for sensors, HATs, MCP3008s, straps, and power banks (Pis already owned).

---

## 5. Fallback Plan

If the three-Pi wireless design proves too unreliable or time-consuming to get working:

0. **Already built in — keyboard/AUTO fallback.** The game already lets any part be played on keyboard or handed to AUTO, and `pi_client.py --mock` simulates a glove from any computer. So even if a glove is broken on demo day, the band can still play and be judged — this isn't a "last resort," it's already how we're testing today.
1. **First fallback — go wired.** Skip the per-glove Pi + Wi-Fi networking and instead run each glove's 6-wire bundle directly to MCP3008 breakouts wired to the host computer (e.g., over USB-serial or a shared SPI breakout). Sensing, calibration, and the on-screen guide stay exactly the same — we just lose the "wearable" aspect and players are tethered to the host by a cable.
2. **Second fallback — narrow to one glove.** If even the wired version can't be finished for all three gloves in time, get **one glove fully working end-to-end** (finger sensing → host → on-screen guide → correct sound), and present the other two instruments as a stretch goal / what we'd build next, clearly documented as such.

---

## 6. Functioning Project

**Software side is already functioning** (playable today on keyboard/AUTO, or with `--mock` gloves): pick a song, assign each part (melody/chords/drums) to GLOVE, KEYS or AUTO, and play — notes scroll down a highway, taps are judged PERFECT/GREAT/GOOD/MISS in real time, and the band gets a combo and a letter rank at the end. There's also a record-your-own-chart mode for any MP3/M4A/WAV.

**What's still needed for "functional" with real hardware:** one real glove (FSRs → MCP3008 → Pi 5 → Wi-Fi → server) driving a part in the live game, which is the goal for the Dec 1 check-off. Full description of the demoed system to be filled in after that check-off.

## 7. Documentation of Design Process

### 7a. Storyboard / initial concept sketches (hand-drawn, no AI)

The rubric requires this to be actual pen-and-paper work, so these must be photos of physical sketches/notes, not anything generated. Aim for:

- **3–6 storyboard panels** showing the scenario in sequence: e.g. (1) person sits down, (2) puts on the gloves, (3) picks a song on screen, (4) taps fingers as notes scroll by, (5) band plays together, (6) score/rank shown. Each panel = one small drawing + a one-line caption of what's happening.
- **Brainstorm/idea notes** — whatever you actually scribbled while deciding between concepts (e.g. the original "Drum on Any Surface" webcam idea next to the glove idea, with pros/cons). Messy is fine — it's evidence of real exploration, not a final deliverable.

Photograph each sheet flat, in good light, so the drawing and any handwriting is legible. Save them as `media/sketches/sketch-01.jpg`, `sketch-02.jpg`, etc. (numbered in the order they happened), then drop them in here:

<!-- IMAGE: storyboard panels -->

![Storyboard](media/sketches/sketch-01.jpg)

<!-- IMAGE: brainstorm / idea notes -->

![Idea notes](media/sketches/sketch-02.jpg)

### 7b. Build timeline (photos/videos of the idea developing)

One photo (or short clip) per major milestone, roughly in this order:

1. First breadboard test — bare MCP3008 + one FSR wired up, with the test script running
2. First glove with sensors mounted on fingertips (before wiring to the Pi)
3. Glove wired to the breadboard, mid-debug
4. Soldered proto HAT on a Pi, glove plugged/wired in
5. Pi + HAT mounted on the forearm strap, worn
6. All three gloves next to each other

Save as `media/build/01-breadboard.jpg` through `media/build/06-three-gloves.jpg` (rename to match what you actually capture), then embed:

<!-- IMAGE: build timeline, one per milestone -->

![Build step 1 — breadboard test](media/build/01-breadboard.jpg)

### 7c. Iteration log (reflection tied to each change)

A short running log, one entry per real design change — not a summary at the end, but written close to when it happened. Format:

> **[Date] — [What changed]**
> We tried _X_. It didn't work because _Y_. So we changed to _Z_.

Examples of entries you already have material for from the design conversation: dropping the webcam (occlusion/calibration risk), moving from a wired single-host design to one Pi per glove, moving the game host from a Pi to a laptop. Add new entries here as the hardware build hits real snags (e.g. a sensor reads noisy, a plug keeps falling out, Wi-Fi drops taps).

<!-- ITERATION LOG: add entries below as they happen -->

- **[date]** — _entry here_

## 8. Archive of Code & Design Files

The game software is built and lives in [`Final Project/code/`](code/) in this repo (synced from teammate Tony's fork, where it's maintained):

| File                                                    | Runs on             | What it does                                                                                    |
| :------------------------------------------------------ | :------------------ | :---------------------------------------------------------------------------------------------- |
| `server.py`                                             | Host computer       | Serves the game page, relays glove taps over WebSocket (`aiohttp`)                              |
| `pi_client.py`                                          | Each Pi             | Reads the 5 finger sensors via MCP3008, sends taps (`--mock` mode for testing without hardware) |
| `static/index.html`, `game.js`, `audio.js`, `style.css` | Browser             | The game itself — lobby, note highway, judging/scoring, sound                                   |
| `static/songs.js`                                       | Browser             | Song definitions (notes/chords/drum patterns per part)                                          |
| `charts/legends-never-die.gloveband.json`               | Browser             | A ready-made full chart for all three gloves                                                    |
| `start-mac.command`                                     | Host computer (Mac) | One-click setup + launch                                                                        |

This code is synced from Tony's fork as of Nov 30 — re-sync `Final Project/code/` from there before the final write-up if it changes further.

## 9. Video

_(To fill in — video of user testing with non-team participants.)_

## 10. Reflections

_(To fill in — what we learned, what we'd do differently, how work distribution actually played out vs. the plan in section 1.)_

## 11. Group Work Distribution Questionnaire

_(To fill in at the end — how work actually broke down vs. the plan above.)_
