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
- **Dec 7 (final presentations):** Done — live demo with two working gloves (melody + chords), classmates tried it at our table during the walk-around.
- **Dec 7–14:** Finishing documentation, photos/video, and write-up.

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

At final presentations (Dec 7), **two of the three gloves were working end-to-end**: a player puts on a glove wired to a Pi 5 (MCP3008 reading the five fingertip FSRs), the Pi sends taps over Wi-Fi to `server.py` on a laptop, and the browser game shows the falling notes, judges each tap (PERFECT/GREAT/GOOD/MISS), and plays the matching sound. The drum part ran on AUTO/keyboard as the built-in fallback for the glove that wasn't finished in time — the game doesn't need all three gloves to be playable, which is exactly why we built that fallback in.

<!-- IMAGE: the finished setup, laptop + both gloves -->

![Setup overview with both gloves and the game screen](media/final/setup-overview-with-game-screen.jpeg)

![Both gloves with their Pi 5 + MCP3008 units](media/final/gloves-with-pis-overhead.jpg)

![Live gameplay — judged taps and score](media/final/gameplay-miss-judgement.jpeg)
![Live gameplay — live score](media/final/gameplay-score-closeup.jpeg)

## 7. Documentation of Design Process

### 7a. Storyboard / initial concept sketches (hand-drawn, no AI)

Our original 6-panel storyboard, sketched on paper before any code was written. It walks through: students noticing the gloves at the Maker Lab → putting them on and seeing the screen → picking an instrument and song ("Let It Go") → tapping fingers along to on-screen cues → players interacting with each other mid-song → the final score screen with a winner.

![Hand-drawn storyboard](media/sketches/storyboard-01.jpg)

### 7b. Build timeline (photos of the idea developing)

Close-up shots of the finger-sensor wiring on the gloves, taken mid-build:

![Glove sensor wiring, closeup 1](media/build/glove-sensor-wiring-closeup-1.jpeg)
![Glove sensor wiring, closeup 2](media/build/glove-sensor-wiring-closeup-2.jpeg)

_(More build photos — earlier breadboard-only stage, bare Pi + MCP3008 before the gloves were wired in — to add if we find them; what's here already shows the wiring that didn't make it into the final showcase photos.)_

### 7c. Iteration log (reflection tied to each change)

A short running log, one entry per real design change — not a summary at the end, but written close to when it happened. Format:

> **[Date] — [What changed]**
> We tried _X_. It didn't work because _Y_. So we changed to _Z_.

Examples of entries you already have material for from the design conversation: dropping the webcam (occlusion/calibration risk), moving from a wired single-host design to one Pi per glove, moving the game host from a Pi to a laptop. Add new entries here as the hardware build hits real snags (e.g. a sensor reads noisy, a plug keeps falling out, Wi-Fi drops taps).

<!-- ITERATION LOG: add entries below as they happen -->

- **[date]** — _entry here_

## 7d. Test with Users

At final presentations (Dec 7), classmates stopped by our table during the walk-around and tried the gloves themselves — this is our non-team user testing.

![Classmates trying a glove, 1](media/testing/classmates-trying-glove-1.jpeg)
![Classmates trying a glove, 2](media/testing/classmates-trying-glove-2.jpeg)
![Crowd around the demo, 1](media/testing/crowd-watching-demo-1.jpeg)
![Crowd around the demo, 2](media/testing/crowd-watching-demo-2.jpeg)
![Crowd around the demo, 3](media/testing/crowd-watching-demo-3.jpeg)
![Crowd around the demo, 4](media/testing/crowd-watching-demo-4.jpeg)
![Users smiling while trying the gloves](media/testing/users-smiling-trying-gloves.jpeg)
![User trying a glove, closeup](media/testing/users-trying-gloves-closeup.jpeg)

Video clips from the same session: `media/testing/video-1.mp4` through `video-7.mp4`.

**Still needed here (fill in before submitting):**
- Who tried it (roughly how many people, classmates vs. strangers)
- What we told them to do / how we set up the test
- What we actually observed — 2–3 concrete things (confusion, a bug, a "this is fun" reaction, missed notes, etc.)
- Any scores/ranks testers got
- What we changed as a result (add to the iteration log in 7c too)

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

Video of user testing lives in `Final Project/media/testing/video-1.mp4` through `video-7.mp4`, recorded during the Dec 7 final presentation walk-around. GitHub doesn't play `.mp4` inline in a README, so link directly to one or two of the best clips here once reviewed, or upload the best one to YouTube/Drive and link it for the write-up.

## 10. Reflections

_(To fill in — what we learned, what we'd do differently, how work distribution actually played out vs. the plan in section 1.)_

## 11. Group Work Distribution Questionnaire

_(To fill in at the end — how work actually broke down vs. the plan above.)_
