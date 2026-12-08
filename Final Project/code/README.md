# Glove Band

A rhythm game for the Glove Band project. Each Raspberry Pi glove sends finger taps over Wi-Fi to a
server on your computer. The browser game shows scrolling notes, judges every tap
(PERFECT / GREAT / GOOD / MISS), plays the music and ranks the band at the end (S, A, B, C, D).

```
 Pi 1 (melody glove) ─┐
 Pi 2 (chord glove)  ─┼── Wi-Fi ──► server.py on the computer ──► game page in Chrome ──► speakers
 Pi 3 (drum glove)   ─┘            (port 8080)                     (http://localhost:8080)
```

It can also run with **one phone per player** (see *Phones* below): each phone pairs with that player's
glove: it shows their notes and which finger to press next, plays their glove, and adds FEVER, live
band call-outs and cheers. The computer plays the whole band through its speakers too.

```
 Alex: glove + Pi 1 ──┐               ┌──► Alex's phone: notes, NEXT finger, his glove's sound, FEVER, his score
 Sam:  glove + Pi 2 ──┼─► server.py ──┼──► Sam's phone
                      │               └──► big screen + speakers: the whole band, live scoreboard, results
```

## Files

| File | Runs on | What it does |
|---|---|---|
| `server.py` | Computer | Serves the pages, pairs gloves with phones, relays taps, keeps one clock |
| `static/index.html`, `game.js` | Computer's browser | The big screen: lobby, note highway, backing music, scoring, results |
| `static/phone.html`, `phone.js` | Each player's phone | Pair gloves, pick parts, your own notes and score |
| `static/songs.js` | Both | The songs. Edit it to add your own |
| `pi_client.py` | Each Pi | Reads the finger sensors (one MCP3008 per glove) and sends taps |

## 1. Start the server (computer)

**On a Mac, the easy way:** double-click `start-mac.command`. The first run sets up the Python
packages (about a minute), then the game opens in your browser. Leave the window open while you play.
If macOS says it can't check the file, right-click it → **Open** → **Open** (only needed once). If it asks
whether Python may accept incoming connections, click **Allow** so the Pis can connect.

**Any computer, by hand:** needs Python 3.9 or newer.

```bash
pip install aiohttp qrcode
python server.py
```

It prints something like:

```
  Big screen:  http://localhost:8080
  Phones:      http://192.168.137.1:8080/phone
  Pis connect: ws://192.168.137.1:8080/ws/glove
```

Open the big screen in Chrome. Note the `ws://…` address: the Pis need it. Phones use the `http://…/phone` one.

**Network tips**
- The computer and all Pis must be on the same network. School Wi-Fi often blocks devices from
  talking to each other, so turn on the computer's hotspot (Windows: Settings → Mobile hotspot,
  Mac: Internet Sharing) or bring a cheap travel router.
- If Windows asks about the firewall the first time, allow Python on **private networks**.

## 2. Set up each Pi

Once per Pi:

```bash
sudo raspi-config                 # Interface Options → SPI → Enable, then reboot
python3 -m venv --system-site-packages ~/gb
~/gb/bin/pip install websockets
```

Copy `pi_client.py` onto the Pi (USB stick, `scp`, or GitHub).

Check the wiring first. You should see each bar jump when you press that finger:

```bash
~/gb/bin/python pi_client.py --monitor
```

Then connect to the game. Use the address the server printed, and give each Pi its own part:

```bash
~/gb/bin/python pi_client.py --server ws://192.168.137.1:8080/ws/glove --part melody --name "Pi 1"
~/gb/bin/python pi_client.py --server ws://192.168.137.1:8080/ws/glove --part chord  --name "Pi 2"
~/gb/bin/python pi_client.py --server ws://192.168.137.1:8080/ws/glove --part rhythm --name "Pi 3"
```

Keep your fingers off the sensors for the first second; that's when it measures the resting level.
The glove appears in the game lobby straight away, and its finger boxes light up as you tap.

## Phones: one per player, one glove each

Each player has a phone and one glove (one Pi with one MCP3008, exactly as built). The phone shows
the falling notes, a big **NEXT ▸ finger** cue, a glow on the finger to press and how each hit landed
(PERFECT, GREAT, ...). It plays the player's glove and game sounds (hit sparkles, combo fanfares,
FEVER). The computer plays everything through its speakers too (every glove, the backing music and any
instrument nobody picked) and shows a live scoreboard. With two gloves: two players, and the computer
plays the third instrument.

**Interactive extras on the phone**
- **FEVER:** good hits fill the FEVER meter (misses drain it). When it's full the phone says
  *TAP THE SCREEN FOR FEVER!*: tap it with your free hand for 8 seconds of double points. The lanes
  glow and the big screen announces it.
- **Combo milestones** (10, 25, 50, 100 …) pop up with a fanfare and appear on the big screen.
- **Band feed:** each phone shows the other players' live scores and calls out their FEVERs and combos.
- **Cheers:** emoji buttons in the lobby and on the results screen float up on the big screen and on
  every other phone.
- **Glove check:** in the lobby, press each finger once; when all five work the phone says *Glove ready*.
- Android phones also vibrate on misses, milestones and FEVER.

**Gloves.** Start each Pi as usual, with its own name:

```bash
~/gb/bin/python pi_client.py --server ws://192.168.137.1:8080/ws/glove --name "Pi 1"
~/gb/bin/python pi_client.py --server ws://192.168.137.1:8080/ws/glove --name "Pi 2"
```

Give every Pi a different `--name`; phones remember their glove by that name.

**Phones.** All phones must be on the same Wi-Fi as the computer.
1. Scan the QR code in the big screen's **3 · Phones** section, or open the address printed by the
   server (`http://<computer>:8080/phone`). Enter a name and press **JOIN THE BAND**.
2. **Pair your glove:** tap **Pair**, then press any finger on your glove. Or pick it from the list.
   Each finger lights up and counts taps, so the phone doubles as a sensor check. A glove paired to
   one phone never plays on anyone else's.
3. **Pick your instrument:** Melody, Chords or Drums. Each new phone starts on one nobody has yet;
   the buttons show who else picked what. Two players can pick the same one; each is scored on their own.
4. Leave **Play along** ticked. The big screen lists every phone with its glove and instrument.

**Play.** Pick a song on the big screen and press **PLAY**. Every phone counts in and starts on the same
beat (they sync clocks with the server). Instruments picked on phones are not auto-played by the
computer. During the song the big screen shows each phone's live score; at the end every phone
shows its own rank, and the big screen shows the whole band. **Esc** on the big screen stops
everyone.

- **Put each phone where its player can see it** (a stand or strapped to the wrist). The screen stays on
  during a song.
- **No sound?** Click the big screen once so its sound is on (the pill turns green). On a phone, tap
  *Tap here to turn sound on* if it shows; on iPhone also check the silent switch. Each phone has
  volume, glove-sound and sound-effect switches in *Settings*, and a **Test sound** button.
- **Glove delay fix** and **Note speed** are set per phone.
- Pairings last while the server runs. A glove no phone has paired keeps working with the big
  screen as before, using its `--part`.

## 3. Play

1. Pick a song.
2. For each part choose **GLOVE** (Pi), **KEYS** (keyboard) or **AUTO** (computer plays it).
   Parts switch to GLOVE by themselves when a glove connects.
3. Press **PLAY**. After a 4-beat count-in, tap as each note reaches the line. **Esc** quits.

Keyboard keys: melody `Q W E R T` · chords `A S D F G` · drums `Z X C V B` (thumb → pinky).

What each finger plays is shown on the lobby cards and on the notes, and changes per song:

| Glove | Thumb → Pinky |
|---|---|
| Melody | five notes, e.g. A B C D E |
| Chords | five chords, e.g. Am F C G Em |
| Drums | kick, snare, hi-hat, tom, crash |

### Scoring

| Judgement | Timing | Points |
|---|---|---|
| PERFECT | within ±45 ms | 300 |
| GREAT | within ±90 ms | 200 |
| GOOD | within ±140 ms | 100 |
| MISS | note passed | 0, combo resets |

Every 10 notes in a row raises your multiplier (up to ×4). At the end each player and the band get
a rank from accuracy: **S** ≥ 95%, **A** ≥ 85%, **B** ≥ 70%, **C** ≥ 55%, else **D**, plus stars and
badges like FULL COMBO. Best scores are saved per song.

## No sound?

Sound always comes from the game page in the browser, never from the Pi.

- Browsers keep a page silent until you click it or press a key. Glove taps don't count. Click
  anywhere on the page once (the pill at the top turns green: **Sound on**), or press **🔊 Test sound**.
  If a glove taps while sound is off, a red banner tells you.

## Checking the sensors

1. **On the Pi, no server needed:** `python3 pi_client.py --monitor`. Each finger shows a bar and a
   number from 0 to 1. Pressing a sensor should push its number up (about 0.3–1.0).
   - Every number stays at 0.00 → SPI is off (`sudo raspi-config` → Interface Options → SPI) or the
     MCP3008's power/CLK/DOUT/DIN/CS wires are wrong.
   - One finger never moves → that FSR's two wires: one to 3.3 V, the other to its CH pin.
   - A finger reads near 1.00 without pressing → its 10 kΩ resistor from CH to GND is missing.
2. **Pi to server:** `python3 pi_client.py --server ws://<computer-ip>:8080/ws/glove --part chord -v`.
   The Pi prints `tap Index  vel 0.62` for every press, and the server window prints *Glove connected*.
   No taps printed while the monitor bars move → lower the threshold: `--threshold 0.06`.
3. **Server to game:** on the game page, click once (pill turns green). Each press lights up its finger,
   adds one to that finger's count, shows its strength under the buttons, and plays the sound.
- Check the *Volume* slider, your computer's volume, and that the browser tab isn't muted.
- Still nothing? Try Chrome: open `http://localhost:8080` in it.

## Tuning

- **Taps missed** → lower the threshold: `--threshold 0.06`. **Extra taps** → raise it: `--threshold 0.15`.
- **Always "LATE" with gloves** → raise *Glove delay fix* in the lobby (it subtracts Wi-Fi and sensor delay).
  Always "EARLY" → lower it.
- **Notes too fast or too slow** → *Note speed* slider (seconds a note takes to fall).

## Testing without gloves

- Set parts to **KEYS** and play on the keyboard.
- Pretend to be a Pi from any computer (type 1–5 and Enter to tap):
  `python pi_client.py --mock --server ws://localhost:8080/ws/glove --part chord`

## Play your own song (bring your own track)

The last card in the song list, **+ Your song**, plays any audio file you have (MP3, M4A, WAV) as the
backing track, and you make the note chart yourself by playing along.

1. Click **+ Your song**, then **♪ Load your audio file**. Set the title and tempo (the tempo is only
   used for the four-click count-in).
2. Optional: type lyric lines in the box, one per line.
3. In *Set up the band*, set the parts you want to record to **KEYS** or **GLOVE** and the rest to **AUTO**.
4. Press **● RECORD CHART**. After four clicks the track starts; tap along on your gloves or keys.
   Press **Space** as each lyric line starts. Press **Esc** or **Enter** to stop and save (it also
   stops by itself at the end of the track).
5. Press **PLAY**. Your taps are now the notes, and the lyrics show above the highway at the times
   you marked.

Each recording only replaces the parts you recorded, so you can record melody, chords and drums in
separate passes (or one per player). Untick *Play glove sounds over the track* if you only want to hear
the track. *Glove sounds from* picks which song's notes and chords the gloves play.

The chart and lyrics are saved in the browser, but the audio file is not: load it again after a reload.
**Export chart** saves a `.gloveband.json` file you can share; **Import chart** loads one (load the same
audio file with it). **Clear notes** wipes the recorded notes and lyric timings.

To time lyric lines without re-recording notes, set every part to **AUTO**, type the lines, and press
**● RECORD CHART**: only the Space-bar timings are saved.

### Ready-made chart: Legends Never Die

`charts/legends-never-die.gloveband.json` is a full chart (all three gloves, about 3:55) synced to the
Against the Current MP3. In **+ Your song**, load your MP3, then **Import chart** and pick this file.
The chord and drum notes follow the track's 140 BPM beat grid, its chord changes (E, C, D, Am, with the
B chords left to the band) and each section's groove. The melody glove plays an original line on the
chord notes, not the vocal melody. No lyrics are included; type your own lines if you want them on
screen.

A chart can set `offset` (seconds to the track's first beat) so the count-in clicks land on the beat,
and `sections` (`[{"name": "Chorus", "t": 62.08}, …]`) for the section banners.

## Adding songs

Songs live in `static/songs.js`. Copy an entry in `SONGS` and change:

- `bpm`, `title`, `key`
- `melody.labels` / `melody.midi`: the five notes on the melody glove
- `chord.labels` / `chord.voicings` / `chord.roots`: the five chords on the chord glove
- `sections`: each has `bars`, a chord progression `prog` (using your five chord labels), and
  patterns for melody (`mel`), chords (`chord`) and drums (`drum`). Use `mel: 'rest'` for a
  chords-and-drums-only section. New patterns are lists of `[beat, finger]`.

"Legends Never Die" uses the song's chords, tempo and a drum groove; the melody glove plays an original
harmony line rather than the vocal melody. The other three songs are originals written for this project.

## Start a Pi's client automatically on boot (optional)

Create `/etc/systemd/system/gloveband.service` (change the user, address and part):

```ini
[Unit]
Description=Glove Band glove client
After=network-online.target
Wants=network-online.target

[Service]
User=pi
ExecStart=/home/pi/gb/bin/python /home/pi/pi_client.py --server ws://192.168.137.1:8080/ws/glove --part melody --name "Pi 1"
Restart=always

[Install]
WantedBy=multi-user.target
```

Then `sudo systemctl enable --now gloveband`.
