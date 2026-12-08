'use strict';
// Glove Band player phone: one player's glove. It shows the falling notes and which finger to press next,
// plays the glove and game sounds, runs FEVER (tap the screen with your free hand), shows the rest of the
// band live and sends cheers. The big screen plays the band as well.

const COLORS = ['#3ee6ff', '#ff4f8b', '#ffd24a', '#69db7c', '#b197fc', '#ffa94d'];
const SLOTS = ['glove'];   // one glove per player

function normParts(p) { return { glove: p && PARTS.includes(p.glove) ? p.glove : null }; }
const FONT = '"Segoe UI", system-ui, -apple-system, sans-serif';

function store(key, value) { try { localStorage.setItem('gloveband.phone.' + key, JSON.stringify(value)); } catch (e) { /* private mode */ } }
function load(key, fallback) {
  try { const v = localStorage.getItem('gloveband.phone.' + key); return v == null ? fallback : JSON.parse(v); } catch (e) { return fallback; }
}

const P = {
  cid: load('cid', null) || ('ph-' + Math.random().toString(36).slice(2, 10)),
  name: load('name', ''),
  color: load('color', COLORS[Math.floor(Math.random() * COLORS.length)]),
  parts: normParts(load('parts', null)),   // null until picked: the server then assigns a free one
  ready: load('ready', true),
  latencyMs: load('latency', 30),
  travel: load('travel', 1.8),
  volume: load('volume', 0.8),
  phoneSound: load('phoneSound', true),     // play my glove's notes on this phone
  sfx: load('sfx', true),                   // hit / combo / FEVER sound effects
  joined: false,
  ws: null, connected: false, clock: new ClockSync(),
  roster: { gloves: [], phones: [] },
  hostSong: null,
  listen: null, listenTimer: null,
  counts: { glove: [0, 0, 0, 0, 0] },
  screen: 'join',
  game: null, wake: null, synth: null,
  particles: [],
  checked: new Set(), gloveReady: false,    // lobby glove check: press every finger once
  band: {},                                 // other players' live scores during a song
  feed: [],                                 // call-outs: "Sam is on FEVER!"
  cheerAt: 0,
};
store('cid', P.cid);

const $ = (id) => document.getElementById(id);
const canvas = $('stage');
const ctx = canvas.getContext('2d');
let W = 0, H = 0;

// ------------------------------------------------------------------ sound
const CHEERS = ['👏', '🔥', '🎸', '🤘', '😂', '❤️'];
const MILESTONES = [10, 25, 50, 75, 100, 150, 200, 300];
const FEVER_SECONDS = 8;

function ensureSynth() {
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* iOS silent switch */ }
  if (!P.synth) {
    P.synth = new Synth(); P.synth.setVolume(P.volume);
    P.synth.ctx.onstatechange = updateSoundGate;
  }
  P.synth.resume().then(updateSoundGate);
  return P.synth;
}
function soundOn() { return !!(P.synth && P.synth.ctx.state === 'running'); }
function updateSoundGate() { $('sound-gate').classList.toggle('hidden', soundOn() || !P.joined || P.screen === 'join'); }
for (const ev of ['pointerdown', 'pointerup', 'click', 'touchend', 'keydown']) {
  window.addEventListener(ev, () => { if (!soundOn() && P.joined) ensureSynth(); }, { capture: true, passive: true });
}

function tone(freq, t, dur, peak = 0.08, type = 'sine', endFreq = 0) {
  const c = P.synth.ctx;
  const o = c.createOscillator();
  const gn = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
  gn.gain.setValueAtTime(0.0001, t);
  gn.gain.exponentialRampToValueAtTime(peak, t + 0.008);
  gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(gn); gn.connect(P.synth.playerBus);
  o.start(t); o.stop(t + dur + 0.05);
}
const midiHz = (m) => 440 * Math.pow(2, (m - 69) / 12);
function arp(notes, step, peak = 0.07, type = 'triangle', dur = 0.22) {
  const t = P.synth.now + 0.01;
  notes.forEach((m, i) => tone(midiHz(m), t + i * step, dur, peak, type));
}
function sfx(name, arg) {
  if (!P.sfx || !soundOn()) return;
  const t = P.synth.now + 0.005;
  if (name === 'perfect') { tone(2093, t, 0.06, 0.03); tone(3136, t + 0.035, 0.08, 0.025); }
  else if (name === 'miss') tone(140, t, 0.16, 0.09, 'square', 70);
  else if (name === 'milestone') arp(arg >= 50 ? [72, 76, 79, 84, 88] : [72, 76, 79, 84], 0.07, 0.08);
  else if (name === 'fever-ready') { tone(988, t, 0.12, 0.07, 'triangle'); tone(1319, t + 0.12, 0.2, 0.07, 'triangle'); }
  else if (name === 'fever-on') { P.synth.riser(t, 0.5); arp([76, 79, 83, 88, 91], 0.06, 0.09, 'sawtooth', 0.18); }
  else if (name === 'fever-off') tone(880, t, 0.5, 0.06, 'triangle', 220);
  else if (name === 'cheer') tone(660, t, 0.1, 0.05, 'sine', 990);
  else if (name === 'glove-ready') arp([67, 72, 76, 79], 0.08, 0.07);
  else if (name === 'results') {
    const seq = { S: [72, 76, 79, 84, 88, 91], A: [72, 76, 79, 84, 88], B: [72, 76, 79, 84], C: [72, 74, 76], D: [72, 67, 60] }[arg] || [72];
    arp(seq, 0.11, 0.09, 'triangle', 0.35);
  }
}

function floatCheer(emoji, who) {
  const el = document.createElement('div');
  el.className = 'float-cheer';
  el.style.left = `${10 + Math.random() * 75}%`;
  el.innerHTML = `${escapeHtml(emoji)}<small>${escapeHtml(who || '')}</small>`;
  $('floats').appendChild(el);
  setTimeout(() => el.remove(), 2500);
}

function sendCheer(emoji) {
  if (performance.now() - P.cheerAt < 400) return;
  P.cheerAt = performance.now();
  sendMsg({ type: 'event', kind: 'cheer', emoji });
  floatCheer(emoji, 'you');
  sfx('cheer');
  buzz(15);
}

function feed(text, color) {
  P.feed.push({ text, color: color || '#ffffff', at: performance.now() });
  if (P.feed.length > 4) P.feed.shift();
}

function soundSong() {   // which song's note names to show
  if (P.game) return P.game.song;
  return SONGS.find((s) => P.hostSong && s.id === P.hostSong.id) || SONGS[0];
}

function toast(text, ms = 3200) {
  const el = $('toast');
  el.textContent = text;
  el.classList.remove('hidden');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.add('hidden'), ms);
}

function buzz(ms) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* not supported */ } }

// ------------------------------------------------------------------ network
function sendMsg(m) { if (P.ws && P.ws.readyState === 1) P.ws.send(JSON.stringify(m)); }

function connect() {
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/phone`);
  P.ws = ws;
  ws.onopen = () => {
    P.connected = true;
    P.clock.start(ws);
    if (P.joined) sendHello();
    renderConn();
  };
  ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch (err) { return; } onMessage(m); };
  ws.onclose = () => {
    P.connected = false;
    P.clock.stop();
    renderConn();
    setTimeout(connect, 1500);
  };
}

function sendHello() {
  sendMsg({ type: 'hello', cid: P.cid, name: P.name || 'Player', color: P.color, parts: P.parts, ready: P.ready });
  sendMsg({ type: 'state', state: P.screen === 'playing' ? 'playing' : P.screen === 'results' ? 'results' : 'lobby' });
}

function sendSetup() { sendMsg({ type: 'setup', name: P.name || 'Player', color: P.color, parts: P.parts, ready: P.ready }); }

function onMessage(m) {
  if (m.type === 'pong') P.clock.onPong(m);
  else if (m.type === 'roster') {
    P.roster = m;
    const me = m.phones.find((p) => p.cid === P.cid);
    if (me && !P.parts.glove && me.parts.glove) P.parts.glove = me.parts.glove;   // free instrument picked by the server
    if (P.screen === 'lobby') renderLobby();
  }
  else if (m.type === 'host-song') { P.hostSong = m; if (P.screen === 'lobby') renderBand(); }
  else if (m.type === 'tap') onTap(m.slot, m.finger, m.vel, 'glove');
  else if (m.type === 'paired') {
    stopListening(false);
    P.checked = new Set(); P.gloveReady = false;
    toast(`Paired with ${m.glove}${(P.roster.gloves.find((g) => g.name === m.glove) || { hands: [] }).hands.length > 1 ? ' (' + m.hand + ')' : ''}. Press a finger to check it.`);
    buzz(60);
  } else if (m.type === 'pair-busy') toast(`${m.glove} belongs to ${m.owner}. Unpair it on their phone first.`, 4500);
  else if (m.type === 'listen-cancelled') { stopListening(false); toast('Another phone started pairing, so pairing here was cancelled.'); }
  else if (m.type === 'start') startBand(m);
  else if (m.type === 'stop') {
    if (P.game && P.game.mode === 'band' && P.screen === 'playing') { leaveGame(); toast('The big screen stopped the song.'); }
  } else if (m.type === 'phone-score') {
    P.band[m.cid] = { name: m.name, color: m.color, score: m.score || 0, combo: m.combo || 0, fever: !!m.fever };
  } else if (m.type === 'phone-event') onBandEvent(m);
  else if (m.type === 'error') toast(m.error || 'Something went wrong.');
}

function onBandEvent(m) {
  if (m.kind === 'cheer') { floatCheer(m.emoji, m.name); sfx('cheer'); return; }
  if (P.screen !== 'playing') return;
  if (m.kind === 'fever' && m.on) feed(`🔥 ${m.name} is on FEVER!`, '#ffa94d');
  else if (m.kind === 'milestone') feed(`${m.name}: ${m.combo} combo!`, m.color);
}

// ------------------------------------------------------------------ lobby
function mySlots() {
  const me = P.roster.phones.find((p) => p.cid === P.cid);
  return me ? me.slots : { glove: null };
}

function renderConn() {
  const c = $('conn');
  c.className = 'pill ' + (P.connected ? 'on' : 'off');
  c.textContent = P.connected ? 'Connected' : 'Reconnecting…';
}

function renderLobby() {
  $('me-dot').style.background = P.color;
  $('me-name').textContent = P.name || 'Player';
  renderConn();
  renderHands();
  renderParts();
  renderBand();
}

function gloveLabel(name, hand) {
  const g = P.roster.gloves.find((x) => x.name === name);
  return escapeHtml(name) + (g && g.hands.length > 1 ? ` · ${hand}` : '');
}

function renderHands() {
  const slots = mySlots();
  for (const slot of SLOTS) {
    const el = $('hand-' + slot);
    const s = slots[slot];
    const part = P.parts[slot];
    const listening = P.listen === slot;
    el.classList.toggle('listening', listening);
    const options = [];
    for (const g of P.roster.gloves) {
      for (const hand of g.hands) {
        const owner = g.paired[hand];
        if (owner && owner.cid !== P.cid) continue;
        if (s && s.glove === g.name && s.hand === hand) continue;
        options.push(`<option value="${escapeHtml(g.name)}#${hand}">${gloveLabel(g.name, hand)}</option>`);
      }
    }
    const gloveText = s ? `${gloveLabel(s.glove, s.hand)}${s.online ? '' : ' (offline)'}` : 'Not paired';
    el.innerHTML = `
      <div class="hand-head"><span class="hand-name">${part ? `${PART_INFO[part].icon} ${PART_INFO[part].name.toUpperCase()}` : 'GLOVE'}</span>
        <span class="hand-glove ${s && s.online ? 'ok' : ''}">${s ? '● ' : ''}${gloveText}</span></div>
      <div class="fingers">${[0, 1, 2, 3, 4].map((l) => `
        <div class="finger ${P.checked.has(l) ? 'checked' : ''}" id="f-${slot}-${l}" style="--c:${LANE_COLORS[l]}">
          <b>${part ? escapeHtml(noteLabel(soundSong(), part, l)) : FINGER_NAMES[l][0]}</b><small>${FINGER_NAMES[l]}</small>
          <i id="c-${slot}-${l}">${P.counts[slot][l]}</i></div>`).join('')}</div>
      ${s ? `<div id="gcheck" class="gcheck ${P.gloveReady ? 'ok' : ''}">${gloveCheckText()}</div>` : ''}
      ${listening
        ? `<div class="listen-msg"><span>Press any finger on your glove…</span>
             <button class="ghost-btn" data-act="cancel">Cancel</button></div>`
        : `<div class="hand-actions">
             <button class="ghost-btn pair" data-act="pair">${s ? 'Re-pair' : 'Pair'}</button>
             <select data-act="pick"><option value="">${options.length ? 'or pick a glove…' : 'no free gloves online'}</option>${options.join('')}</select>
             ${s ? '<button class="ghost-btn" data-act="unpair">Unpair</button>' : ''}
           </div>`}`;
    el.querySelectorAll('[data-act]').forEach((btn) => {
      const act = btn.dataset.act;
      if (act === 'pick') {
        btn.onchange = () => {
          if (!btn.value) return;
          const i = btn.value.lastIndexOf('#');
          sendMsg({ type: 'pick', slot, glove: btn.value.slice(0, i), hand: btn.value.slice(i + 1) });
        };
      } else {
        btn.onclick = () => {
          if (act === 'pair') startListening(slot);
          else if (act === 'cancel') stopListening(true);
          else if (act === 'unpair') sendMsg({ type: 'unpair', slot });
        };
      }
    });
  }
}

function startListening(slot) {
  P.listen = slot;
  sendMsg({ type: 'listen', slot });
  clearTimeout(P.listenTimer);
  P.listenTimer = setTimeout(() => { if (P.listen) { stopListening(true); toast('No glove tap arrived. Tap Pair to try again.'); } }, 30000);
  renderHands();
}

function stopListening(tellServer) {
  if (tellServer) sendMsg({ type: 'listen', slot: null });
  P.listen = null;
  clearTimeout(P.listenTimer);
  if (P.screen === 'lobby') renderHands();
}

function renderParts() {
  for (const slot of SLOTS) {
    const el = $('parts-' + slot);
    el.innerHTML = PARTS.map((p) => {
      const others = P.roster.phones.filter((x) => x.cid !== P.cid && x.parts.glove === p).map((x) => x.name);
      return `<button class="${P.parts[slot] === p ? 'on' : ''}" style="--pc:${PART_INFO[p].color}" data-p="${p}">
        ${PART_INFO[p].icon} ${PART_INFO[p].name}<small>${others.length ? 'also: ' + others.map(escapeHtml).join(', ') : ''}</small></button>`;
    }).join('');
    el.querySelectorAll('button').forEach((btn) => { btn.onclick = () => setPart(slot, btn.dataset.p); });
  }
}

function setPart(slot, part) {
  P.parts[slot] = part;
  store('parts', P.parts);
  sendSetup();
  renderLobby();
}

function renderBand() {
  const el = $('band-status');
  const hs = P.hostSong;
  const part = P.parts.glove;
  const taken = new Set(P.roster.phones.filter((x) => x.ready).map((x) => x.parts.glove).filter(Boolean));
  if (part) taken.add(part);
  const computer = PARTS.filter((p) => !taken.has(p)).map((p) => PART_INFO[p].name);
  if (!P.connected) el.innerHTML = 'Not connected to the big screen yet.';
  else if (!part) el.innerHTML = 'Pick an instrument to join the band.';
  else if (!P.ready) el.innerHTML = `You're sitting out. Tick the box to play in the next song.`;
  else {
    el.innerHTML = `Next song on the big screen: <b>${hs && hs.title ? escapeHtml(hs.title) : 'not picked yet'}</b>.<br>`
      + `You'll play <b style="color:${PART_INFO[part].color}">${PART_INFO[part].name}</b>`
      + (computer.length ? `; the computer plays ${computer.join(' and ')}.` : '.')
      + '<br><small>Your glove plays on this phone and on the big screen. Fill the FEVER meter with good hits, then tap the screen.</small>';
  }
  $('ready').checked = P.ready;
}

function gloveCheckText() {
  return P.gloveReady ? '✓ Glove ready: every finger works' : `Glove check: press each finger once (${P.checked.size}/5)`;
}

function flashChip(slot, lane) {
  const first = !P.checked.has(lane);
  P.checked.add(lane);
  if (first) {
    const f0 = document.getElementById(`f-${slot}-${lane}`);
    if (f0) f0.classList.add('checked');
    if (P.checked.size === 5 && !P.gloveReady) { P.gloveReady = true; sfx('glove-ready'); buzz([30, 40, 30]); }
    const gc = document.getElementById('gcheck');
    if (gc) { gc.textContent = gloveCheckText(); gc.classList.toggle('ok', P.gloveReady); }
  }
  const f = document.getElementById(`f-${slot}-${lane}`);
  if (f) {
    f.classList.add('flash');
    clearTimeout(f._t);
    f._t = setTimeout(() => f.classList.remove('flash'), 140);
  }
  const c = document.getElementById(`c-${slot}-${lane}`);
  if (c) c.textContent = P.counts[slot][lane];
}

function bindLobby() {
  $('ready').onchange = (e) => { P.ready = e.target.checked; store('ready', P.ready); sendSetup(); renderBand(); };
  $('me').onclick = () => showJoin();

  const lat = $('latency'), sp = $('speed'), vol = $('volume');
  lat.value = P.latencyMs; sp.value = P.travel; vol.value = P.volume;
  const out = () => {
    $('lat-out').textContent = `${P.latencyMs} ms`;
    $('speed-out').textContent = `${P.travel.toFixed(1)} s`;
    $('vol-out').textContent = `${Math.round(P.volume * 100)}%`;
  };
  vol.oninput = () => { P.volume = +vol.value; store('volume', P.volume); if (P.synth) P.synth.setVolume(P.volume); out(); };
  $('phone-sound').checked = P.phoneSound;
  $('phone-sound').onchange = (e) => { P.phoneSound = e.target.checked; store('phoneSound', P.phoneSound); };
  $('sfx').checked = P.sfx;
  $('sfx').onchange = (e) => { P.sfx = e.target.checked; store('sfx', P.sfx); };
  $('test-sound').onclick = () => {
    const synth = ensureSynth();
    const t = synth.now + 0.08;
    synth.play(soundSong(), P.parts.glove || 'melody', 0, t, 0.9, synth.playerBus);
    synth.play(soundSong(), P.parts.glove || 'melody', 2, t + 0.3, 0.9, synth.playerBus);
    setTimeout(() => sfx('milestone', 10), 700);
  };
  $('sound-gate').onclick = () => ensureSynth();
  document.querySelectorAll('[data-cheers]').forEach((box) => {
    box.innerHTML = CHEERS.map((e) => `<button type="button" aria-label="cheer ${e}">${e}</button>`).join('');
    box.querySelectorAll('button').forEach((b, i) => { b.onclick = () => sendCheer(CHEERS[i]); });
  });
  lat.oninput = () => { P.latencyMs = +lat.value; store('latency', P.latencyMs); out(); };
  sp.oninput = () => { P.travel = +sp.value; store('travel', P.travel); out(); };
  out();
  $('r-back').onclick = showLobby;
  $('quit').onclick = () => leaveGame();
}

// ------------------------------------------------------------------ join
function showJoin() {
  P.screen = 'join';
  for (const id of ['lobby', 'results']) $(id).classList.add('hidden');
  $('join').classList.remove('hidden');
  $('j-name').value = P.name;
  const box = $('j-colors');
  box.innerHTML = COLORS.map((c) => `<button type="button" class="${c === P.color ? 'on' : ''}" style="background:${c}" data-c="${c}" aria-label="colour ${c}"></button>`).join('');
  box.querySelectorAll('button').forEach((b) => { b.onclick = () => { P.color = b.dataset.c; showJoin(); }; });
  updateSoundGate();
}

function join() {
  P.name = ($('j-name').value || '').trim().slice(0, 24) || `Player ${Math.floor(Math.random() * 90 + 10)}`;
  store('name', P.name); store('color', P.color);
  ensureSynth();
  const first = !P.joined;
  P.joined = true;
  if (first) sendHello(); else sendSetup();
  showLobby();
}

function showLobby() {
  P.screen = 'lobby';
  $('join').classList.add('hidden');
  $('results').classList.add('hidden');
  $('quit').classList.add('hidden');
  $('lobby').classList.remove('hidden');
  sendMsg({ type: 'state', state: 'lobby' });
  renderLobby();
  updateSoundGate();
}

// ------------------------------------------------------------------ playing
function newStats() { return { score: 0, combo: 0, maxCombo: 0, accSum: 0, judged: 0, PERFECT: 0, GREAT: 0, GOOD: 0, MISS: 0, mult: 1 }; }
function activeSlots() { return SLOTS.filter((s) => P.parts[s]); }

function songFromStart(m) {
  if (m.song === 'custom' && m.custom) {
    const base = SONGS.find((x) => x.id === m.custom.soundsFrom) || SONGS[0];
    return { id: 'custom', custom: true, title: m.title || 'Custom song', bpm: m.custom.bpm || 120, color: '#38d9a9',
      melody: base.melody, chord: base.chord, style: base.style, chart: m.custom, audioDuration: m.audioDuration };
  }
  return SONGS.find((x) => x.id === m.song) || null;
}

function startBand(m) {
  if (!P.joined) return;
  if (!P.ready || !activeSlots().length) {
    toast('A song started on the big screen. Tick "Play along" to join the next one.', 4500);
    return;
  }
  const song = songFromStart(m);
  if (!song) { toast("This phone doesn't have that song. Reload the page."); return; }
  if (!P.clock.ready) { toast('Still syncing with the big screen. You will join the next song.'); return; }
  // m.at = server time of the song's beat 0; audioLatency = how late the big screen's speakers sound it
  begin(song, m.at, Math.max(0, +m.audioLatency || 0), P.travel);
}

function begin(song, start, audioLatency, travel) {
  stopGameLoop();
  const mode = 'band';
  const chart = buildChart(song);
  const slots = activeSlots().map((slot) => ({
    slot, part: P.parts[slot],
    notes: chart.notes[P.parts[slot]].map((n) => ({ t: n.t, lane: n.lane })),
    cursor: 0, stats: newStats(), popup: null, flash: [0, 0, 0, 0, 0],
  }));
  P.band = {}; P.feed = [];
  P.game = { mode, song, chart, slots, start, audioLatency, travel, done: false,
    fever: { meter: 0, ready: false, active: false, until: 0, used: 0 }, milestone: null, shakeAt: 0,
    lastSent: 0, shownScore: 0, sectionIdx: -1, banner: null };
  P.particles = [];
  P.screen = 'playing';
  for (const id of ['join', 'lobby', 'results']) $(id).classList.add('hidden');
  $('quit').classList.remove('hidden');
  if (document.activeElement) document.activeElement.blur();
  sendMsg({ type: 'state', state: 'playing' });
  try { if (navigator.wakeLock) navigator.wakeLock.request('screen').then((l) => { P.wake = l; }).catch(() => {}); } catch (e) { /* no wake lock */ }
  ensureSynth();
  updateSoundGate();
}

function stopGameLoop() {
  try { if (P.wake) P.wake.release(); } catch (e) { /* already released */ }
  P.wake = null;
}

function leaveGame() {
  stopGameLoop();
  P.game = null;
  showLobby();
}

function songTime() { return P.clock.serverNow() - P.game.start - P.game.audioLatency; }

function onTap(slot, lane, vel, source) {
  if (!SLOTS.includes(slot) || !(lane >= 0 && lane <= 4)) return;
  P.counts[slot][lane]++;
  const g = P.game;
  const playing = g && P.screen === 'playing';
  const part = P.parts[slot];
  if (P.phoneSound && soundOn() && (part || !playing)) {
    P.synth.play(playing ? g.song : soundSong(), part || 'melody', lane, P.synth.now, vel, P.synth.playerBus);
  }
  if (!playing) { flashChip(slot, lane); return; }
  const s = g.slots.find((x) => x.slot === slot);
  if (!s) return;
  s.flash[lane] = 1;
  const t = songTime() - (source === 'glove' ? P.latencyMs / 1000 : 0);
  let best = null, bestD = Infinity;
  for (let i = s.cursor; i < s.notes.length; i++) {
    const n = s.notes[i];
    if (n.t - t > GOOD_WIN) break;
    if (n.judged || n.lane !== lane) continue;
    const d = Math.abs(n.t - t);
    if (d < bestD) { best = n; bestD = d; }
  }
  if (!best || bestD > GOOD_WIN) return;
  const judge = JUDGES.find((j) => bestD <= j.win);
  registerHit(s, best, judge, t - best.t);
}

function registerHit(s, note, judge, delta) {
  const st = s.stats;
  note.judged = judge.name;
  st[judge.name]++;
  st.judged++;
  st.combo++;
  st.maxCombo = Math.max(st.maxCombo, st.combo);
  st.mult = 1 + Math.min(3, Math.floor(st.combo / 10));
  const g = P.game;
  const fv = g.fever;
  st.score += judge.score * st.mult * (fv.active ? 2 : 1);
  st.accSum += judge.acc;
  if (!fv.active && !fv.ready) {
    fv.meter = Math.min(1, fv.meter + ({ PERFECT: 0.08, GREAT: 0.05, GOOD: 0.02 })[judge.name]);
    if (fv.meter >= 1) { fv.ready = true; sfx('fever-ready'); buzz([40, 40, 40]); }
  }
  if (judge.name === 'PERFECT') sfx('perfect');
  if (MILESTONES.includes(st.combo)) {
    g.milestone = { text: `${st.combo} COMBO!`, at: performance.now() };
    sfx('milestone', st.combo);
    buzz(50);
    sendMsg({ type: 'event', kind: 'milestone', combo: st.combo });
  }
  s.popup = { text: judge.name, color: judge.color, sub: judge.name === 'PERFECT' ? '' : (delta < 0 ? 'EARLY' : 'LATE'), at: performance.now() };
  const p = panels.find((x) => x.s === s);
  if (p) burst(p.x + (note.lane + 0.5) * p.laneW, p.hitY, LANE_COLORS[note.lane], judge.name === 'PERFECT' ? 14 : 8);
}

function registerMiss(s, note) {
  const st = s.stats;
  note.judged = 'MISS';
  st.MISS++;
  st.judged++;
  st.combo = 0;
  st.mult = 1;
  s.popup = { text: 'MISS', color: MISS_COLOR, sub: '', at: performance.now() };
  const g = P.game;
  if (!g.fever.active && !g.fever.ready) g.fever.meter = Math.max(0, g.fever.meter - 0.12);
  g.shakeAt = performance.now();
  sfx('miss');
  buzz(35);
}

function totals() {
  const g = P.game;
  let score = 0, accSum = 0, total = 0, judged = 0, combo = 0, maxCombo = 0;
  const counts = { PERFECT: 0, GREAT: 0, GOOD: 0, MISS: 0 };
  for (const s of g.slots) {
    score += s.stats.score; accSum += s.stats.accSum; total += s.notes.length; judged += s.stats.judged;
    combo += s.stats.combo; maxCombo = Math.max(maxCombo, s.stats.maxCombo);
    for (const k in counts) counts[k] += s.stats[k];
  }
  return { score, acc: judged ? accSum / judged : 1, finalAcc: total ? accSum / total : 0, total, judged, combo, maxCombo, ...counts };
}

function startFever() {
  const g = P.game;
  if (!g || !g.fever.ready || g.fever.active) return;
  g.fever.active = true;
  g.fever.ready = false;
  g.fever.used++;
  g.fever.until = songTime() + FEVER_SECONDS;
  sfx('fever-on');
  buzz([60, 30, 60]);
  sendMsg({ type: 'event', kind: 'fever', on: true });
}

function update() {
  const g = P.game;
  const t = songTime();
  if (g.fever.active) {
    g.fever.meter = Math.max(0, (g.fever.until - t) / FEVER_SECONDS);
    if (t >= g.fever.until) {
      g.fever.active = false; g.fever.meter = 0;
      sfx('fever-off');
      sendMsg({ type: 'event', kind: 'fever', on: false });
    }
  }
  for (const s of g.slots) {
    while (s.cursor < s.notes.length) {
      const n = s.notes[s.cursor];
      if (n.judged) { s.cursor++; continue; }
      if (n.t < t - GOOD_WIN) { registerMiss(s, n); s.cursor++; continue; }
      break;
    }
    for (let l = 0; l < 5; l++) s.flash[l] = Math.max(0, s.flash[l] - 0.08);
  }
  const secs = g.chart.sections;
  let si = -1;
  for (let i = 0; i < secs.length; i++) if (t >= secs[i].t) si = i;
  if (si !== g.sectionIdx) {
    g.sectionIdx = si;
    if (si >= 0) g.banner = { text: secs[si].name.toUpperCase(), at: performance.now() };
  }
  if (g.mode === 'band' && performance.now() - g.lastSent > 500 && t > -1) {
    g.lastSent = performance.now();
    const tt = totals();
    sendMsg({ type: 'score', score: tt.score, combo: tt.combo, acc: tt.acc, judged: tt.judged, total: tt.total, fever: g.fever.active });
  }
  if (!g.done && t > g.chart.duration + 1.5) { g.done = true; finish(); }
}

function finish() {
  const g = P.game;
  stopGameLoop();
  const tt = totals();
  const rank = rankFor(tt.finalAcc);
  const hands = g.slots.map((s) => ({
    slot: s.slot, part: s.part, score: s.stats.score, acc: s.notes.length ? s.stats.accSum / s.notes.length : 0,
    maxCombo: s.stats.maxCombo, PERFECT: s.stats.PERFECT, GREAT: s.stats.GREAT, GOOD: s.stats.GOOD, MISS: s.stats.MISS, notes: s.notes.length,
  }));
  if (g.mode === 'band') {
    sendMsg({ type: 'result', song: g.song.title, score: tt.score, acc: tt.finalAcc, rank, maxCombo: tt.maxCombo,
      PERFECT: tt.PERFECT, GREAT: tt.GREAT, GOOD: tt.GOOD, MISS: tt.MISS, total: tt.total, hands });
  }
  P.screen = 'results';
  sendMsg({ type: 'state', state: 'results' });
  $('quit').classList.add('hidden');
  $('r-song').textContent = g.song.title;
  const rEl = $('r-rank');
  rEl.textContent = rank;
  rEl.className = 'rank-letter rank-' + rank;
  $('r-stars').innerHTML = [0, 1, 2, 3, 4].map((i) => `<span class="${i < STARS[rank] ? 'on' : ''}">★</span>`).join('');
  $('r-title').textContent = RANK_TITLES[rank];
  $('r-score').textContent = tt.score.toLocaleString();
  $('r-acc').textContent = `Accuracy ${(tt.finalAcc * 100).toFixed(1)}% · max combo ${tt.maxCombo}`;
  $('r-hands').innerHTML = hands.map((h) => `
    <div class="r-hand"><div class="top-line"><span style="color:${PART_INFO[h.part].color}">${PART_INFO[h.part].icon} ${PART_INFO[h.part].name}</span>
      <span>${h.score.toLocaleString()} · ${(h.acc * 100).toFixed(0)}%</span></div>
      <div class="stats"><div><b style="color:${JUDGES[0].color}">${h.PERFECT}</b>Perfect</div><div><b style="color:${JUDGES[1].color}">${h.GREAT}</b>Great</div>
        <div><b style="color:${JUDGES[2].color}">${h.GOOD}</b>Good</div><div><b style="color:${MISS_COLOR}">${h.MISS}</b>Miss</div></div></div>`).join('');
  $('results').classList.remove('hidden');
  P.lastResult = { rank, score: tt.score, acc: tt.finalAcc, hands, fevers: g.fever.used };
  sfx('results', rank);
  if (rank === 'S' || rank === 'A') buzz([40, 60, 40]);
}

// ------------------------------------------------------------------ the free hand: tap the screen for FEVER
canvas.addEventListener('pointerdown', (e) => {
  if (P.screen !== 'playing' || !P.game) return;
  e.preventDefault();
  if (P.game.fever.ready) startFever();
}, { passive: false });

// ------------------------------------------------------------------ drawing
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.floor(W * dpr); canvas.height = Math.floor(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function beatPulse() {
  const g = P.game;
  if (!g || P.screen !== 'playing') return 0;
  const tb = songTime() - (g.chart.offset || 0);
  if (tb < -4 * g.chart.beat) return 0;
  const frac = ((tb / g.chart.beat) % 1 + 1) % 1;
  return Math.pow(1 - frac, 4);
}

function drawBackground() {
  const pulse = beatPulse();
  const grd = ctx.createLinearGradient(0, 0, 0, H);
  grd.addColorStop(0, '#0b0620');
  grd.addColorStop(1, '#1d0b3f');
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W / 2, H, 10, W / 2, H, H * (0.75 + 0.08 * pulse));
  glow.addColorStop(0, `rgba(155, 80, 255, ${0.25 + 0.25 * pulse})`);
  glow.addColorStop(1, 'rgba(155, 80, 255, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
}

let panels = [];
function layout() {
  const g = P.game;
  const n = g.slots.length;
  const gap = n > 1 ? 8 : 0;
  const top = Object.keys(P.band).length ? 108 : 88;
  const hitY = H - Math.max(92, Math.min(128, H * 0.15));
  const pw = Math.min(n === 1 ? 460 : 380, (W - 16 - gap * (n - 1)) / n);
  const total = pw * n + gap * (n - 1);
  const x0 = (W - total) / 2;
  panels = g.slots.map((s, i) => ({ s, x: x0 + i * (pw + gap), w: pw, laneW: pw / 5, top, hitY }));
  return { x0, total };
}

function drawGame() {
  const g = P.game;
  const t = songTime();
  const L = layout();
  const tt = totals();
  g.shownScore += (tt.score - g.shownScore) * 0.2;
  const shake = performance.now() - g.shakeAt < 160;
  ctx.save();
  if (shake) ctx.translate((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 6);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#a99fd0';
  ctx.font = `700 10px ${FONT}`;
  ctx.fillText((P.name || 'YOU').toUpperCase(), L.x0, 18);
  ctx.fillStyle = '#ffffff';
  ctx.font = `900 24px ${FONT}`;
  ctx.fillText(Math.round(g.shownScore).toLocaleString(), L.x0, 44);
  ctx.textAlign = 'right';
  const right = L.x0 + L.total - (W - (L.x0 + L.total) < 52 ? 48 : 0);
  ctx.fillStyle = '#a99fd0';
  ctx.font = `700 10px ${FONT}`;
  ctx.fillText(`COMBO · ${(tt.acc * 100).toFixed(0)}%`, right, 18);
  ctx.fillStyle = tt.combo >= 20 ? '#ffd24a' : '#ffffff';
  ctx.font = `900 24px ${FONT}`;
  ctx.fillText(String(tt.combo), right, 44);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#f3efff';
  ctx.font = `800 13px ${FONT}`;
  const sec = g.chart.sections[Math.max(0, g.sectionIdx)];
  ctx.fillText(g.fever.active ? `🔥 FEVER ×2 · ${Math.ceil(g.fever.until - t)}s` : t < 0 ? 'GET READY' : (sec ? sec.name.toUpperCase() : g.song.title), W / 2, 40);
  const barY = 58;
  ctx.fillStyle = 'rgba(255,255,255,0.1)';
  roundRect(L.x0, barY, L.total, 5, 2.5); ctx.fill();
  ctx.fillStyle = P.color;
  roundRect(L.x0, barY, Math.max(5, L.total * Math.max(0, Math.min(1, t / g.chart.duration))), 5, 2.5); ctx.fill();

  drawFeverMeter(L, t);
  drawBandStrip(L);
  for (const p of panels) drawPanel(p, t);
  ctx.restore();
  drawFeed(L);
  drawMilestone();
  drawFeverPrompt();

  const tc = t - (g.chart.offset || 0);
  ctx.textAlign = 'center';
  if (tc < 0) {
    const n = Math.ceil(-tc / g.chart.beat);
    if (n <= 4) {
      const frac = 1 - ((-tc / g.chart.beat) % 1);
      ctx.globalAlpha = 1 - frac * 0.6;
      ctx.font = `900 ${Math.round(100 + 50 * (1 - frac))}px ${FONT}`;
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = P.color; ctx.shadowBlur = 30;
      ctx.fillText(String(n), W / 2, H * 0.45);
      ctx.shadowBlur = 0; ctx.globalAlpha = 1;
    }
  } else if (tc < 0.7) {
    ctx.globalAlpha = 1 - tc / 0.7;
    ctx.font = `900 ${Math.round(90 + tc * 100)}px ${FONT}`;
    ctx.fillStyle = '#ffd24a';
    ctx.fillText('GO!', W / 2, H * 0.45);
    ctx.globalAlpha = 1;
  }
  if (g.banner && tc > 0.7) {
    const age = (performance.now() - g.banner.at) / 1000;
    if (age < 1.4) {
      ctx.globalAlpha = Math.min(1, 2 - age * 1.4);
      ctx.font = `900 ${Math.min(44, W / 9)}px ${FONT}`;
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fillText(g.banner.text, W / 2, H * 0.36);
      ctx.globalAlpha = 1;
    }
  }
}

function drawFeverMeter(L, t) {
  const fv = P.game.fever;
  const y = 68, h = 8;
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  roundRect(L.x0, y, L.total, h, 4); ctx.fill();
  if (fv.meter > 0) {
    const grd = ctx.createLinearGradient(L.x0, 0, L.x0 + L.total, 0);
    grd.addColorStop(0, '#ffa94d'); grd.addColorStop(1, '#ff4f8b');
    ctx.fillStyle = grd;
    ctx.globalAlpha = fv.ready ? 0.6 + 0.4 * Math.sin(performance.now() / 120) : 1;
    roundRect(L.x0, y, Math.max(h, L.total * fv.meter), h, 4); ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.textAlign = 'left';
  ctx.font = `800 9px ${FONT}`;
  ctx.fillStyle = fv.ready ? '#ffd24a' : '#a99fd0';
  ctx.fillText(fv.active ? 'FEVER ×2' : fv.ready ? 'FEVER READY: TAP THE SCREEN' : 'FEVER', L.x0, y + h + 10);
}

function drawBandStrip(L) {
  const others = Object.values(P.band).sort((a, b) => b.score - a.score).slice(0, 3);
  if (!others.length) return;
  ctx.textAlign = 'right';
  ctx.font = `700 11px ${FONT}`;
  let x = L.x0 + L.total;
  const y = 98;
  for (const o of others.reverse()) {
    const label = `${o.fever ? '🔥' : ''}${o.name.slice(0, 10)} ${o.score.toLocaleString()} · ${o.combo}×`;
    ctx.fillStyle = '#f3efff';
    ctx.fillText(label, x, y);
    const w = ctx.measureText(label).width;
    ctx.fillStyle = o.color;
    ctx.beginPath(); ctx.arc(x - w - 7, y - 4, 4, 0, Math.PI * 2); ctx.fill();
    x -= w + 22;
  }
}

function drawFeed(L) {
  const now = performance.now();
  P.feed = P.feed.filter((f) => now - f.at < 3000);
  ctx.textAlign = 'center';
  P.feed.slice(-2).forEach((f, i, arr) => {
    const age = (now - f.at) / 3000;
    ctx.globalAlpha = Math.min(1, (1 - age) * 3);
    ctx.font = `800 14px ${FONT}`;
    ctx.fillStyle = 'rgba(10,6,30,0.8)';
    const w = ctx.measureText(f.text).width + 20;
    const y = H * 0.3 + (i - arr.length + 1) * 30;
    roundRect(W / 2 - w / 2, y - 17, w, 24, 12); ctx.fill();
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, W / 2, y);
  });
  ctx.globalAlpha = 1;
}

function drawMilestone() {
  const m = P.game.milestone;
  if (!m) return;
  const age = (performance.now() - m.at) / 1000;
  if (age > 1.2) return;
  const scale = 1 + 0.6 * Math.exp(-age * 10);
  ctx.save();
  ctx.translate(W / 2, H * 0.42);
  ctx.scale(scale, scale);
  ctx.globalAlpha = age < 0.8 ? 1 : 1 - (age - 0.8) / 0.4;
  ctx.textAlign = 'center';
  ctx.font = `900 ${Math.min(46, W / 8)}px ${FONT}`;
  ctx.fillStyle = '#ffd24a';
  ctx.shadowColor = '#ff4f8b'; ctx.shadowBlur = 24;
  ctx.fillText(m.text, 0, 0);
  ctx.restore();
}

function drawFeverPrompt() {
  const fv = P.game.fever;
  if (!fv.ready) return;
  const pulse = 1 + 0.06 * Math.sin(performance.now() / 110);
  ctx.save();
  ctx.translate(W / 2, H * 0.56);
  ctx.scale(pulse, pulse);
  ctx.textAlign = 'center';
  const text = '👆 TAP THE SCREEN FOR FEVER!';
  ctx.font = `900 ${Math.min(20, W / 19)}px ${FONT}`;
  const w = ctx.measureText(text).width + 32;
  ctx.fillStyle = 'rgba(255, 79, 139, 0.92)';
  roundRect(-w / 2, -26, w, 42, 21); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillText(text, 0, 2);
  ctx.restore();
}

function drawPanel(p, t) {
  const g = P.game;
  const s = p.s;
  const info = PART_INFO[s.part];
  const pulse = beatPulse();
  ctx.fillStyle = 'rgba(10, 6, 30, 0.72)';
  roundRect(p.x, p.top, p.w, p.hitY - p.top + 70, 12); ctx.fill();
  if (g.fever.active) {
    const hue = (performance.now() / 8) % 360;
    const fg = ctx.createLinearGradient(0, p.top, 0, p.hitY);
    fg.addColorStop(0, `hsla(${hue}, 100%, 60%, 0.02)`);
    fg.addColorStop(1, `hsla(${(hue + 80) % 360}, 100%, 60%, ${0.18 + 0.12 * pulse})`);
    ctx.fillStyle = fg;
    ctx.fill();
    ctx.strokeStyle = `hsl(${hue}, 100%, 65%)`;
    ctx.lineWidth = 3;
  } else {
    ctx.strokeStyle = info.color + '66';
    ctx.lineWidth = 1.5;
  }
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = info.color;
  ctx.font = `900 12px ${FONT}`;
  ctx.fillText(`${info.icon} ${info.name.toUpperCase()}`, p.x + 10, p.top + 18);
  ctx.textAlign = 'right';
  ctx.fillStyle = s.stats.mult > 1 ? '#ffd24a' : '#a99fd0';
  ctx.font = `800 11px ${FONT}`;
  ctx.fillText(`×${s.stats.mult}`, p.x + p.w - 10, p.top + 18);

  // what to press next
  let next = null;
  for (let i = s.cursor; i < s.notes.length; i++) {
    const n = s.notes[i];
    if (!n.judged && n.t > t - GOOD_WIN) { next = n; break; }
  }
  const nextDt = next ? next.t - t : Infinity;
  ctx.textAlign = 'center';
  if (next && nextDt < 3) {
    ctx.fillStyle = LANE_COLORS[next.lane];
    ctx.font = `900 ${p.w < 260 ? 17 : 20}px ${FONT}`;
    ctx.fillText(`NEXT ▸ ${FINGER_NAMES[next.lane].toUpperCase()}`, p.x + p.w / 2, p.top + 46);
    ctx.fillStyle = '#a99fd0';
    ctx.font = `700 11px ${FONT}`;
    ctx.fillText(noteLabel(g.song, s.part, next.lane), p.x + p.w / 2, p.top + 62);
  } else {
    ctx.fillStyle = '#a99fd0';
    ctx.font = `800 15px ${FONT}`;
    ctx.fillText(next ? `REST · next in ${Math.ceil(nextDt)} s` : 'DONE: well played!', p.x + p.w / 2, p.top + 50);
  }
  const laneTop = p.top + 72;
  for (let l = 0; l < 5; l++) {
    const lx = p.x + l * p.laneW;
    const f = s.flash[l];
    if (f > 0) {
      ctx.fillStyle = hexA(LANE_COLORS[l], 0.22 * f);
      ctx.fillRect(lx + 1, laneTop, p.laneW - 2, p.hitY - laneTop + 60);
    }
    if (l > 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fillRect(lx, laneTop, 1, p.hitY - laneTop + 60);
    }
  }
  ctx.fillStyle = hexA(info.color, 0.5 + 0.5 * pulse);
  ctx.fillRect(p.x + 4, p.hitY - 1.5, p.w - 8, 3);

  const span = p.hitY - laneTop;
  const noteH = Math.max(16, Math.min(22, p.laneW * 0.4));
  ctx.textAlign = 'center';
  ctx.font = `800 ${p.laneW < 40 ? 10 : 12}px ${FONT}`;
  for (let i = Math.max(0, s.cursor - 6); i < s.notes.length; i++) {
    const n = s.notes[i];
    const dt = n.t - t;
    if (dt > g.travel) break;
    if (n.judged && n.judged !== 'MISS') continue;
    if (dt < -0.25) continue;
    const y = p.hitY - (dt / g.travel) * span;
    const x = p.x + n.lane * p.laneW + p.laneW * 0.08;
    const w = p.laneW * 0.84;
    const c = LANE_COLORS[n.lane];
    ctx.globalAlpha = n.judged === 'MISS' ? 0.25 : 1;
    ctx.fillStyle = c;
    roundRect(x, y - noteH / 2, w, noteH, 6); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillRect(x + 4, y - noteH / 2 + 2, w - 8, 2);
    ctx.fillStyle = '#140a2e';
    ctx.fillText(noteLabel(g.song, s.part, n.lane), x + w / 2, y + 4);
  }
  ctx.globalAlpha = 1;

  if (next && nextDt < g.travel) {   // the finger to press glows brighter as its note arrives
    const cx = p.x + (next.lane + 0.5) * p.laneW;
    const k = Math.max(0, 1 - nextDt / g.travel);
    ctx.beginPath(); ctx.arc(cx, p.hitY, Math.min(p.laneW * 0.38, 22) + 6 + 6 * k, 0, Math.PI * 2);
    ctx.lineWidth = 3 + 3 * k;
    ctx.strokeStyle = hexA(LANE_COLORS[next.lane], 0.25 + 0.6 * k);
    ctx.stroke();
  }
  for (let l = 0; l < 5; l++) {
    const cx = p.x + (l + 0.5) * p.laneW;
    const f = s.flash[l];
    const r = Math.min(p.laneW * 0.38, 22) * (1 + 0.15 * f);
    ctx.beginPath(); ctx.arc(cx, p.hitY, r, 0, Math.PI * 2);
    ctx.fillStyle = f > 0 ? hexA(LANE_COLORS[l], 0.35 + 0.5 * f) : 'rgba(20,10,46,0.9)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = LANE_COLORS[l];
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 11px ${FONT}`;
    ctx.fillText(FINGER_NAMES[l][0], cx, p.hitY + 4);
    ctx.fillStyle = '#a99fd0';
    ctx.font = `600 ${p.laneW < 40 ? 8 : 9}px ${FONT}`;
    ctx.fillText(FINGER_NAMES[l].toUpperCase(), cx, p.hitY + r + 26);
  }

  const cx = p.x + p.w / 2;
  if (s.stats.combo >= 3) {
    ctx.globalAlpha = 0.9;
    ctx.font = `900 ${s.stats.combo >= 30 ? 34 : 28}px ${FONT}`;
    ctx.fillStyle = s.stats.combo >= 30 ? '#ffd24a' : '#ffffff';
    ctx.fillText(String(s.stats.combo), cx, p.hitY - 150);
    ctx.font = `800 10px ${FONT}`;
    ctx.fillStyle = '#a99fd0';
    ctx.fillText('COMBO', cx, p.hitY - 135);
    ctx.globalAlpha = 1;
  }
  const pop = s.popup;
  if (pop) {
    const age = (performance.now() - pop.at) / 1000;
    if (age < 0.7) {
      const scale = 1 + 0.5 * Math.exp(-age * 14);
      ctx.globalAlpha = age < 0.45 ? 1 : 1 - (age - 0.45) / 0.25;
      ctx.save();
      ctx.translate(cx, p.hitY - 95);
      ctx.scale(scale, scale);
      ctx.font = `900 ${p.w < 200 ? 18 : 22}px ${FONT}`;
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, 0, 0);
      if (pop.sub) { ctx.font = `800 10px ${FONT}`; ctx.fillStyle = '#ffffff'; ctx.fillText(pop.sub, 0, 15); }
      ctx.restore();
      ctx.globalAlpha = 1;
    }
  }
}

function burst(x, y, color, count) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 90 + Math.random() * 200;
    P.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 100, life: 0, max: 0.4 + Math.random() * 0.3, color, size: 2 + Math.random() * 3 });
  }
}

function drawParticles(dt) {
  P.particles = P.particles.filter((q) => (q.life += dt) < q.max);
  for (const q of P.particles) {
    q.x += q.vx * dt; q.y += q.vy * dt; q.vy += 500 * dt;
    ctx.globalAlpha = 1 - q.life / q.max;
    ctx.fillStyle = q.color;
    ctx.fillRect(q.x, q.y, q.size, q.size);
  }
  ctx.globalAlpha = 1;
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  drawBackground();
  if (P.screen === 'playing' && P.game) {
    update();
    if (P.game && P.screen === 'playing') drawGame();
  }
  drawParticles(dt);
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------------ start
window.addEventListener('resize', resize);
resize();
bindLobby();
$('j-go').onclick = join;
$('j-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
if (P.name) { P.joined = true; showLobby(); } else showJoin();
connect();
requestAnimationFrame(frame);
