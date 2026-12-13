# Final Project

**Team:** Rohil Saraf, Yuxuan Wang (yw2946), Max Corkran (mc3223), Xie Li (xl2323)

**Project name: Glove Band**

---

## 1. Team & Work Distribution

Original plan, one glove and one shared software piece per person:

| Person | Hardware (planned) | Software (shared piece) |
| :--- | :--- | :--- |
| Rohil Saraf | Melody glove: sensors, wiring, Pi 5 + MCP3008 setup | Tap detection and signal processing (MCP3008 reads, debouncing, per-finger calibration) |
| Yuxuan Wang (yw2946) | Chord glove: sensors, wiring, Pi 5 + MCP3008 setup | Networking (host hotspot, Pi to host protocol, latency testing) |
| Max Corkran (mc3223) | Drum glove: sensors, wiring, Pi 5 + MCP3008 setup | Sound engine (playback, instrument mapping, latency tuning) |
| Xie Li (xl2323) | Sensor calibration and QA across gloves | On-screen note/rhythm guide |

We ended up building two gloves (melody and chords), not three. See **how it actually split** below and the full breakdown in §10 and §11.

**How it actually split:** Yuxuan Wang (goes by Tony) and Xie Li (goes by Jack) did the coding: the server, game UI, and Pi client. Rohil Saraf and Max Corkran did the hardware assembly (gloves, wiring, Pi + MCP3008 setup) and the documentation.

---

## 2. Big Idea

**Glove Band** turns gloves into instruments: melody, chords, and drums. Each glove has a force-sensitive resistor on every fingertip. A Raspberry Pi 5 worn on the forearm, with an MCP3008 ADC on a proto HAT, reads that glove's five fingers and sends tap events over Wi-Fi to `server.py` on a host laptop. The host runs a browser-based rhythm game (`static/index.html` + `game.js`): notes scroll down a highway, each glove's finger boxes light up as the player taps, and every tap is judged PERFECT, GREAT, GOOD, or MISS against the beat. At the end of a song each player and the whole band get a letter rank (S to D) plus combo bonuses like FULL COMBO.

We built two gloves, melody and chords. Drums always plays on AUTO or keyboard. Any part can be played by a connected glove, by keyboard (`Q W E R T` for melody, `A S D F G` for chords, `Z X C V B` for drums, thumb to pinky), or set to AUTO so the computer plays it. That means the game is playable and testable before any glove is wired up. There's also a "bring your own song" mode: load any MP3, M4A, or WAV, record a note chart by tapping along, and play it back. A full ready-made chart ("Legends Never Die") ships with the project alongside a few original songs in `static/songs.js`.

This replaces our original "Drum on Any Surface" concept (webcam + surface-tracking gloves). We dropped the webcam because it added occlusion and calibration risk without adding to the core interaction. Fingertip sensing alone is enough to know which finger is tapping and how hard.

---

## 3. Project Timeline

- **Done (Nov 16 to 18 working sessions):** Settled on the final design after iterating through several versions (webcam and gloves, then a wired single host, then one Pi per glove, then Pi per glove with a laptop as host). Priced and identified parts.
- **Done, ahead of schedule:** The host-side software is built and working: `server.py` relays glove taps over WebSocket to the browser, the game UI has a note highway, scoring, ranking, and a keyboard/AUTO fallback per part, and `pi_client.py` reads the five finger sensors via MCP3008 and sends taps (with a `--mock` mode for testing without hardware). A ready-made song and chart ship with it. The game was playable end to end on keyboard/AUTO well before the check-off.
- **By functional check-off (week of Dec 1):** Got one real glove talking to the server: FSR taps read through the MCP3008, sent over Wi-Fi, judged, and played with low enough latency to feel responsive.
- **Dec 1 to 7:** Built the second glove (chords), got both Pis connecting to the server reliably, calibrated tap thresholds per player.
- **Dec 7 (final presentations):** Done. Live demo with both gloves (melody and chords) working; classmates tried it at our table during the walk-around.
- **Dec 7 to 14:** Finishing documentation, photos, video, and write-up.

---

## 4. Parts to Acquire

| Part | Qty | Notes |
| :--- | :--- | :--- |
| Raspberry Pi 5 | 2 | One per glove |
| MCP3008 ADC chip (+ DIP-16 socket) | 2 (+1 spare) | Pi 5 has no analog input, needed to read the FSRs |
| Proto HAT (40-pin, full-size Pi) | 2 | One per Pi, holds the MCP3008 + resistors, solders onto the GPIO header |
| Force-sensitive resistor (FSR 402, 1/2") | 10 (+5 spares) | One per fingertip, 2 gloves x 5 fingers |
| 10k ohm resistors | 10 (+spares) | One per finger channel, pull-down to ground |
| Thin fitted gloves | 2 | Base for mounting sensors |
| Hookup wire, heat-shrink, thread/Velcro | 1 set | Wiring fingertip sensors to the HAT, mounting Pi to forearm strap |
| Forearm strap/armband | 2 | Holds the Pi + power bank on each player's arm |
| USB-C power bank (5V/3A) | 2 | Powers each worn Pi |
| microSD card | 2 (if not already set up) | Per Pi, if not already imaged |
| Host computer | 1 (existing laptop) | Runs the display, sound engine, and receives Wi-Fi taps |

Estimated total: ~$170 to 200 for sensors, HATs, MCP3008s, straps, and power banks (Pis already owned).

---

## 5. Fallback Plan

If the multi-glove wireless design proved too unreliable or slow to get working:

0. **Already built in: keyboard/AUTO fallback.** The game lets any part be played on keyboard or handed to AUTO, and `pi_client.py --mock` simulates a glove from any computer. Even if a glove is broken on demo day, the band can still play and be judged. This isn't a last resort, it's how we tested all along.
1. **First fallback: go wired.** Skip the per-glove Pi and Wi-Fi networking, and instead run each glove's wire bundle directly to an MCP3008 breakout wired to the host computer. Sensing, calibration, and the on-screen guide stay the same; we'd just lose the wearable aspect.
2. **Second fallback: narrow the glove count.** If a glove couldn't be finished in time, get the working gloves fully functional end to end and present the rest as a stretch goal. This is what actually happened: we finished melody and chords, and left drums on AUTO/keyboard.

---

## 6. Functioning Project

At final presentations (Dec 7), **both gloves worked end to end**: a player puts on a glove wired to a Pi 5, the MCP3008 reads the five fingertip FSRs, the Pi sends taps over Wi-Fi to `server.py` on a laptop, and the browser game shows the falling notes, judges each tap, and plays the matching sound. Drums ran on AUTO/keyboard, the built-in fallback, since we only built two gloves.

![Setup overview with both gloves and the game screen](media/final/setup-overview-with-game-screen.jpeg)

![Both gloves with their Pi 5 + MCP3008 units](media/final/gloves-with-pis-overhead.jpg)

![Live gameplay, judged taps and score](media/final/gameplay-miss-judgement.jpeg)
![Live gameplay, live score](media/final/gameplay-score-closeup.jpeg)

## 7. Documentation of Design Process

### 7a. Storyboard / initial concept sketches (hand-drawn, no AI)

Our original storyboard, sketched on paper before any code was written. Students notice the gloves at the Maker Lab, put them on and see the screen, pick an instrument and song ("Let It Go"), tap fingers along to on-screen cues, interact with each other mid-song, then see the final score screen with a winner.

![Hand-drawn storyboard](media/sketches/storyboard-01.jpg)

### 7b. Build timeline (photos of the idea developing)

Close-up shots of the finger-sensor wiring on the gloves, taken mid-build:

![Glove sensor wiring, closeup 1](media/build/glove-sensor-wiring-closeup-1.jpeg)
![Glove sensor wiring, closeup 2](media/build/glove-sensor-wiring-closeup-2.jpeg)

_(More build photos, an earlier breadboard-only stage with a bare Pi and MCP3008 before the gloves were wired in, to add if we find them.)_

### 7c. Iteration log

A short running log, one entry per real design change, written close to when it happened.

- **Design phase:** Dropped the webcam-based surface tracking. Occlusion and calibration made it unreliable, and fingertip sensing alone was enough to know which finger tapped and how hard.
- **Design phase:** Moved from a wired single-host design to one Pi per glove, then settled on a laptop as the host instead of a Pi, since the laptop has more compute for the game and sound.
- **Pre-presentation:** We had one shared big screen for setup and play. It didn't scale to showing five-finger cues clearly for multiple players at once, and pairing a glove to a player was awkward with no per-player interface. So we moved individual pairing and per-player note instructions onto each player's phone, keeping the big screen for the overall band view.
- **Dec 7 testing:** Testers said the phone-based individual screens felt distracting. This suggests the next iteration should move back toward a single shared display everyone reads together, instead of relying on individual phones for in-game cues.

## 7d. Test with Users

At final presentations (Dec 7), classmates stopped by our table during the walk-around and tried the gloves themselves. This is our non-team user testing.

![Classmates trying a glove, 1](media/testing/classmates-trying-glove-1.jpeg)
![Classmates trying a glove, 2](media/testing/classmates-trying-glove-2.jpeg)
![Crowd around the demo, 1](media/testing/crowd-watching-demo-1.jpeg)
![Crowd around the demo, 2](media/testing/crowd-watching-demo-2.jpeg)
![Crowd around the demo, 3](media/testing/crowd-watching-demo-3.jpeg)
![Crowd around the demo, 4](media/testing/crowd-watching-demo-4.jpeg)
![Users smiling while trying the gloves](media/testing/users-smiling-trying-gloves.jpeg)
![User trying a glove, closeup](media/testing/users-trying-gloves-closeup.jpeg)

Video clips from the same session (hosted on Drive to keep the repo small):

- [video-1](https://drive.google.com/file/d/1MTXZCUgcWvcunsirSQsW9Cvhhi4d9gez/view)
- [video-2](https://drive.google.com/file/d/1ZtJnZ6uMoBimgYJgFU6z_O5g2kEXVoU5/view)
- [video-3](https://drive.google.com/file/d/1YH4Mm6y-y9qITJQQBxn3Ro7w17y-ZwTj/view)
- [video-4](https://drive.google.com/file/d/1L9JTfLszG5M95Mmk8Ybkb0OrTF3JEOJU/view)
- [video-5](https://drive.google.com/file/d/1gD1hqxzdE6zi_2uIFI8y3wKk_NvCbaS-/view)
- [video-6](https://drive.google.com/file/d/1LgXcpRybarzN6Z09PISJzoJZP-pWDDea/view)
- [video-7](https://drive.google.com/file/d/15XcGXIZPIhRfRj2xxd7x3kW9XuYYLsJ_/view)

**What we did:** classmates stopping by our table during the Dec 7 walk-around put on a glove, picked a song, and played a part (melody or chords) while watching the big screen and their phone for cues.

**What we observed:**
- Testers wanted to try both gloves, not just the one we handed them. Interest in swapping instruments, not just playing one part.
- Fingers got tired on some instruments. The faster, denser parts tire fingers out quicker than others.
- Looking at the phone was a little distracting. Splitting attention between the glove, the phone, and the big screen pulled focus away from the physical tapping itself. More than one tester suggested a single shared screen everyone watches together, like a party game such as Twister, would feel more fun and social than individual phones.
- Some instruments were noticeably easier to play than others. Difficulty isn't balanced across melody and chords yet.
- The wire from glove to Pi restricts movement. Testers said it would be nice to just raise a hand and tap in the air, without being tethered to the board on their forearm.

## 8. Archive of Code & Design Files

The game software is built and lives in [`Final Project/code/`](code/) in this repo, synced from teammate Tony's fork, where it's maintained:

| File | Runs on | What it does |
| :--- | :--- | :--- |
| `server.py` | Host computer | Serves the game page, relays glove taps over WebSocket (`aiohttp`) |
| `pi_client.py` | Each Pi | Reads the 5 finger sensors via MCP3008, sends taps (`--mock` mode for testing without hardware) |
| `static/index.html`, `game.js`, `audio.js`, `style.css` | Browser | The game itself: lobby, note highway, judging/scoring, sound |
| `static/songs.js` | Browser | Song definitions (notes/chords/drum patterns per part) |
| `charts/legends-never-die.gloveband.json` | Browser | A ready-made full chart for all three parts (melody, chords, drums) |
| `start-mac.command` | Host computer (Mac) | One-click setup + launch |

This code is synced from Tony's fork as of Nov 30. Re-sync `Final Project/code/` from there before the final write-up if it changes further.

## 9. Video

Video of user testing, recorded during the Dec 7 final presentation walk-around, is linked from §7d above (hosted on Google Drive, not committed to the repo, to keep it small). [Full folder with all 7 clips](https://drive.google.com/drive/folders/1LgFly6azEs9L6RklRe9fOupOpm13NZNJ).

## 10. Reflections

**What we learned from testing:**
- People want to try every instrument, not just one. Testers kept asking to swap gloves mid-session. Next time, switching instruments between players should be quick and expected, not an afterthought.
- Physical fatigue is a real constraint we hadn't designed for. Denser, faster-tapping instruments tire fingers out noticeably quicker than others. Song and pattern design need to account for this, not just difficulty.
- The phone split attention in a way that hurt the group feeling. We added individual phone screens to solve a real pairing/UI problem (see the iteration log), but testing showed a cost: players looked down at their own phone instead of at each other or the shared screen. Several testers independently suggested a shared screen everyone reads together would make the band feel more like a group performance and less like separate people each on their own phone.
- Instrument difficulty isn't balanced. Melody and chords didn't feel equally hard, which made the experience uneven depending on which glove a tester got.
- The wired glove-to-Pi tether limits the performance itself. More than one tester said they wished they could just raise a hand and tap in the air. The cable is a real constraint on how physical and expressive the playing can be.

**What we'd do differently if we restarted:** prioritize a shared, communal display over individual phone screens sooner, even if it meant a simpler pairing flow. Playtest instrument difficulty earlier instead of discovering the imbalance at the final demo. Explore a wireless or lower-friction way to mount the sensing hardware so players aren't tethered by a cable.

**Work distribution, how it actually played out vs. the plan in §1:** the plan called for everyone to own one glove plus one shared software piece. In practice it split differently: Yuxuan Wang (Tony) and Xie Li (Jack) did the coding (server, game UI, Pi client), while Rohil Saraf and Max Corkran did the hardware assembly and the documentation. The split ended up being coding vs. hardware-and-docs, rather than each person touching both a hardware and a software piece as planned. See §11 for the full questionnaire.

## 11. Group Work Distribution Questionnaire

| Person | Role actually played | Main contributions |
| :--- | :--- | :--- |
| Yuxuan Wang (Tony) | Coding | Server (`server.py`), game UI, phone-pairing feature, Pi client software |
| Xie Li (Jack) | Coding | Server/game UI, Pi client software (paired with Tony on the codebase) |
| Rohil Saraf | Hardware assembly + documentation | Glove wiring (sensor to MCP3008 to Pi), Pi setup, final write-up/README, media organization |
| Max Corkran | Hardware assembly + documentation | Glove wiring, Pi setup, final write-up/README |

This is a different split from the original plan in §1, which called for each person to own one glove and one shared software piece. In practice the team split along coding vs. hardware-and-documentation lines instead. Both halves of the work were real and necessary: the gloves don't work without the software, and the software had nothing to talk to without working gloves. Worth naming honestly here, since the rubric asks group work to be a genuinely joint effort rather than separate pieces loosely joined together.
