'use strict';
// Glove Band game: lobby, live glove input, note highway, scoring and results.

// PARTS, PART_INFO, FINGER_NAMES, LANE_COLORS, JUDGES, rankFor, hexA, ClockSync: see common.js

// ------------------------------------------------------------------ state
const S = {
  synth: null,
  songIndex: 0,
  modes: { melody: 'keys', chord: 'keys', rhythm: 'auto' },
  touched: { melody: false, chord: false, rhythm: false },
  gloves: [],
  latencyMs: 30,
  travel: 1.8,
  volume: 0.8,
  screen: 'lobby',
  game: null,
  scheduler: null,
  particles: [],
  stars: [],
  audio: null,    // your own song: { buffer, name, duration }
  custom: null,   // your own song's chart, saved in the browser
  rec: null,      // recording in progress
  tapCounts: { melody: [0, 0, 0, 0, 0], chord: [0, 0, 0, 0, 0], rhythm: [0, 0, 0, 0, 0] },
  lastTap: {},    // per part: { lane, vel, source }
  gloveTapSilent: false,  // a glove tapped while sound was off
  ws: null,
  clock: new ClockSync(),          // shared clock with the server, for starting phones in sync
  roster: { gloves: [], phones: [] },
  phoneScores: {},                 // live scores from phones during a band song
  phoneResults: {},                // final results from phones
  sentSong: '',
  joinUrl: '',
  bandFeed: [],                    // "Sam is on FEVER!", "Alex: 25 combo!"
};

const $ = (id) => document.getElementById(id);
const canvas = $('stage');
const ctx = canvas.getContext('2d');
let W = 0, H = 0;

function store(key, value) { try { localStorage.setItem('gloveband.' + key, JSON.stringify(value)); } catch (e) { /* storage blocked */ } }
function load(key, fallback) {
  try { const v = localStorage.getItem('gloveband.' + key); return v == null ? fallback : JSON.parse(v); } catch (e) { return fallback; }
}

// ------------------------------------------------------------------ your own song
function defaultCustom() {
  return { title: 'My song', bpm: 120, soundsFrom: SONGS[0].id, gloveSounds: true, lyricsText: '', lyrics: [],
    notes: { melody: [], chord: [], rhythm: [] }, audioName: '' };
}
function saveCustom() { store('custom', S.custom); }
function customSong() {
  const c = S.custom;
  const base = SONGS.find((x) => x.id === c.soundsFrom) || SONGS[0];
  return { id: 'custom', custom: true, title: c.title || 'My song', bpm: c.bpm || 120, color: '#38d9a9',
    melody: base.melody, chord: base.chord, style: base.style, chart: c,
    audioDuration: S.audio ? S.audio.duration : null, muteGloves: !c.gloveSounds };
}
function isCustomSelected() { return S.songIndex >= SONGS.length; }
function currentSong() { return isCustomSelected() ? customSong() : SONGS[S.songIndex]; }
function noteCount(c) { return PARTS.reduce((n, p) => n + (c.notes[p] || []).length, 0); }

function ensureSynth() {
  if (!S.synth) {
    S.synth = new Synth(); S.synth.setVolume(S.volume);
    S.synth.ctx.onstatechange = updateSoundState;
  }
  S.synth.resume().then(updateSoundState);
  return S.synth;
}

function soundOn() { return !!(S.synth && S.synth.ctx.state === 'running'); }

function updateSoundState() {
  const on = soundOn();
  const pill = $('sound-pill');
  pill.className = 'pill ' + (on ? 'on' : 'off');
  pill.textContent = on ? 'Sound on' : 'Sound off: click to turn on';
  if (on) S.gloveTapSilent = false;
  const gate = $('sound-gate');
  gate.textContent = S.gloveTapSilent
    ? '🔇 Your glove tap arrived, but sound is off. Click here (or press any key) to turn it on.'
    : '🔇 Sound is off. Click here (or press any key) to turn it on.';
  gate.classList.toggle('hidden', on || ((S.screen === 'lobby' || S.screen === 'results') && !S.gloveTapSilent));
}

function testSound() {
  const synth = ensureSynth();
  const song = currentSong();
  const t = synth.now + 0.08;
  synth.play(song, 'chord', 0, t, 0.9, synth.playerBus);
  synth.play(song, 'melody', 0, t + 0.25, 0.9, synth.playerBus);
  synth.play(song, 'melody', 2, t + 0.5, 0.9, synth.playerBus);
  synth.play(song, 'rhythm', 0, t, 0.9, synth.playerBus);
  synth.play(song, 'rhythm', 1, t + 0.5, 0.9, synth.playerBus);
  setTimeout(updateSoundState, 150);
}

// Browsers keep pages silent until a click or key press, so turn sound on at every one until it works.
for (const ev of ['pointerdown', 'pointerup', 'click', 'keydown', 'touchend']) {
  window.addEventListener(ev, () => { if (!soundOn()) ensureSynth(); }, { capture: true, passive: true });
}

// ------------------------------------------------------------------ network
function setServer(on, text) {
  const pill = $('server-pill');
  pill.className = 'pill ' + (on ? 'on' : 'off');
  pill.textContent = text;
}

function connect() {
  if (location.protocol === 'file:') { setServer(false, 'Offline: keys only (start server.py for gloves)'); return; }
  const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/game`;
  let ws;
  try { ws = new WebSocket(url); } catch (e) { setTimeout(connect, 2000); return; }
  S.ws = ws;
  ws.onopen = () => {
    setServer(true, 'Server connected');
    S.clock.start(ws);
    S.sentSong = '';
    sendHostSong();
  };
  ws.onmessage = (e) => {
    let m;
    try { m = JSON.parse(e.data); } catch (err) { return; }
    if (m.type === 'gloves') onGloves(m.gloves || []);
    else if (m.type === 'tap') onTap(m.part, m.finger, m.vel, 'glove');
    else if (m.type === 'pong') S.clock.onPong(m);
    else if (m.type === 'phone-tap') onPhoneTap(m);
    else if (m.type === 'phone-event') onPhoneEvent(m);
    else if (m.type === 'roster') { S.roster = m; if (S.screen === 'lobby') { renderPhones(); renderParts(); } }
    else if (m.type === 'phone-score') S.phoneScores[m.cid] = m;
    else if (m.type === 'phone-result') {
      S.phoneResults[m.cid] = m;
      if (S.screen === 'results' && S.game && S.game.band) renderResults(false);
    }
  };
  ws.onclose = () => { S.clock.stop(); setServer(false, 'Server offline: retrying…'); setTimeout(connect, 2000); };
}

function sendWs(m) { if (S.ws && S.ws.readyState === 1) S.ws.send(JSON.stringify(m)); }

function sendHostSong() {
  const song = currentSong();
  const key = `${song.id}|${song.title}`;
  if (key === S.sentSong) return;
  S.sentSong = key;
  sendWs({ type: 'host-song', id: song.id, title: song.title, bpm: song.bpm });
}

// ------------------------------------------------------------------ phones (one per player, each with a pair of gloves)
function bandPhones() {
  return S.roster.phones.filter((p) => p.ready && phonePartsOf(p).length && p.state !== 'playing');
}
function phonePartsOf(p) { return Object.values(p.parts || {}).filter(Boolean); }
function coveredParts() {
  const out = {};
  for (const p of bandPhones()) for (const part of phonePartsOf(p)) (out[part] = out[part] || []).push(p.name);
  return out;
}

function renderPhones() {
  const list = $('phone-list');
  if (!list) return;
  const phones = S.roster.phones;
  const stateText = { lobby: 'In lobby', solo: 'Practising', playing: 'Playing', results: 'Results' };
  list.innerHTML = phones.length ? phones.map((p) => {
    const hands = Object.keys(p.slots).map((slot) => {
      const g = p.slots[slot];
      const part = p.parts[slot];
      return `<div class="ph-hand">
        <b style="color:${part ? PART_INFO[part].color : '#a99fd0'}">${part ? `${PART_INFO[part].icon} ${PART_INFO[part].name}` : 'No instrument'}</b>
        <small class="${g && g.online ? 'live' : ''}">${g ? `● ${escapeHtml(g.glove)}${g.online ? '' : ' (offline)'}` : 'no glove: touch screen'}</small></div>`;
    }).join('');
    return `<div class="ph-card" style="--pc:${escapeHtml(p.color)}">
      <div class="ph-top"><span class="ph-dot"></span><b>${escapeHtml(p.name)}</b>
        <span class="ph-state ${p.ready ? 'ready' : ''}">${p.ready ? '✓ ' : ''}${stateText[p.state] || p.state}</span></div>${hands}</div>`;
  }).join('') : '<p class="ph-empty">No phones yet. Scan the code or open the link on each player\'s phone.</p>';
  const n = bandPhones().length;
  $('play-btn').textContent = n ? `PLAY ▶ +${n} PHONE${n > 1 ? 'S' : ''}` : 'PLAY ▶';
}

async function loadJoinInfo() {
  if (location.protocol === 'file:') return;
  try {
    const info = await (await fetch('/api/info')).json();
    const url = (info.phoneUrls && info.phoneUrls[0]) || `${location.origin}/phone`;
    S.joinUrl = url;
    $('join-url').textContent = url.replace(/^https?:\/\//, '');
    const img = $('join-qr');
    img.onerror = () => img.classList.add('hidden');
    img.src = `/api/qr.svg?url=${encodeURIComponent(url)}`;
  } catch (e) { /* server too old or offline */ }
}

function onGloves(list) {
  S.gloves = list;
  for (const p of PARTS) {
    const has = list.some((g) => g.part === p && g.free !== false);
    if (has && !S.touched[p]) S.modes[p] = 'glove';
  }
  if (S.screen === 'lobby') renderParts();
}

function gloveFor(part) { return S.gloves.find((g) => g.part === part && g.free !== false); }

// ------------------------------------------------------------------ input
function onTap(part, lane, vel, source) {
  if (!PARTS.includes(part) || !(lane >= 0 && lane <= 4)) return;
  flashFinger(part, lane);
  noteTapForCheck(part, lane, vel, source);
  if (S.screen === 'recording' && S.rec) { handleRecordTap(part, lane, vel, source); return; }
  if (S.screen === 'playing' && S.game) { handleGameTap(part, lane, vel, source); return; }
  if (S.synth) S.synth.play(currentSong(), part, lane, S.synth.now, vel, S.synth.playerBus);
  if (!soundOn()) { if (source === 'glove') S.gloveTapSilent = true; updateSoundState(); }
}

function onPhoneEvent(m) {
  if (m.kind === 'cheer') { floatCheer(m.emoji, m.name); return; }
  if (S.screen !== 'playing') return;
  if (m.kind === 'fever') {
    if (S.phoneScores[m.cid]) S.phoneScores[m.cid].fever = !!m.on;
    if (m.on) {
      S.bandFeed.push({ text: `🔥 ${m.name}: FEVER ×2!`, color: '#ffa94d', at: performance.now(), big: true });
      if (S.synth && soundOn()) S.synth.impact(S.synth.now + 0.01);
    }
  } else if (m.kind === 'milestone') {
    S.bandFeed.push({ text: `${m.name}: ${m.combo} COMBO!`, color: m.color || '#ffd24a', at: performance.now() });
  }
  if (S.bandFeed.length > 4) S.bandFeed.shift();
}

function floatCheer(emoji, who) {
  const box = $('floats');
  if (!box) return;
  const el = document.createElement('div');
  el.className = 'float-cheer';
  el.style.left = `${8 + Math.random() * 80}%`;
  el.innerHTML = `${escapeHtml(emoji)}<small>${escapeHtml(who || '')}</small>`;
  box.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

function drawBandFeed() {
  const now = performance.now();
  S.bandFeed = S.bandFeed.filter((f) => now - f.at < 2800);
  ctx.textAlign = 'center';
  S.bandFeed.slice(-3).forEach((f, i, arr) => {
    const age = (now - f.at) / 2800;
    const pop = 1 + 0.35 * Math.exp(-(now - f.at) / 90);
    ctx.save();
    ctx.globalAlpha = Math.min(1, (1 - age) * 3);
    ctx.translate(W / 2, H * 0.3 + (i - arr.length + 1) * 46);
    ctx.scale(pop, pop);
    ctx.font = `900 ${f.big ? 30 : 22}px "Segoe UI", system-ui, sans-serif`;
    const w = ctx.measureText(f.text).width + 36;
    ctx.fillStyle = 'rgba(10, 6, 30, 0.85)';
    roundRect(-w / 2, -30, w, 42, 21); ctx.fill();
    ctx.strokeStyle = f.color; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, 0, 0);
    ctx.restore();
  });
  ctx.globalAlpha = 1;
}

// A glove paired to a phone: the phone judges it and animates it; the big screen plays its sound.
function onPhoneTap(m) {
  const part = m.part, lane = m.finger;
  if (!PARTS.includes(part) || !(lane >= 0 && lane <= 4)) return;
  const g = S.game;
  const playing = S.screen === 'playing' && g;
  const song = playing ? g.song : currentSong();
  if (S.synth && soundOn() && !(playing && song.muteGloves)) S.synth.play(song, part, lane, S.synth.now, m.vel, S.synth.playerBus);
  if (playing) g.flash[part][lane] = 1;
  else { flashFinger(part, lane); noteTapForCheck(part, lane, m.vel, 'glove'); }
  if (!soundOn()) { S.gloveTapSilent = true; updateSoundState(); }
}

function noteTapForCheck(part, lane, vel, source) {
  S.tapCounts[part][lane]++;
  S.lastTap[part] = { lane, vel, source };
  const cnt = document.getElementById(`c-${part}-${lane}`);
  if (cnt) cnt.textContent = S.tapCounts[part][lane];
  const last = document.getElementById(`last-${part}`);
  if (last) {
    last.textContent = `Last tap: ${FINGER_NAMES[lane]} · strength ${Math.round((vel || 0) * 100)}% · from ${source === 'glove' ? 'glove' : 'keyboard'}`;
    last.classList.add('live');
  }
}

window.addEventListener('keydown', (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && !/^(range|checkbox)$/.test(e.target.type)) return;
  if (e.key === 'Escape' && S.screen === 'playing') { quitToLobby(); return; }
  if (S.screen === 'recording') {
    if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); stopRecording(); return; }
    if (e.key === ' ') { e.preventDefault(); stampLyric(); return; }
  }
  if (e.key === 'Enter' && S.screen === 'lobby' && !/^(BUTTON|INPUT)$/.test(e.target.tagName)) { startGame(); return; }
  const k = e.key.toLowerCase();
  for (const p of PARTS) {
    const i = PART_INFO[p].keys.indexOf(k);
    if (i >= 0) {
      e.preventDefault();
      ensureSynth();
      onTap(p, i, 0.85, 'keys');
      return;
    }
  }
});

function flashFinger(part, lane) {
  const el = document.getElementById(`f-${part}-${lane}`);
  if (!el) return;
  el.classList.add('flash');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('flash'), 140);
}

// ------------------------------------------------------------------ lobby
function renderSongs() {
  const list = $('song-list');
  list.innerHTML = '';
  SONGS.forEach((song, i) => {
    const best = load('best.' + song.id, null);
    const card = document.createElement('div');
    card.className = 'song-card' + (i === S.songIndex ? ' selected' : '');
    card.style.setProperty('--accent', song.color);
    card.innerHTML = `
      <h3>${song.title}</h3>
      <p>${song.subtitle}</p>
      <div class="song-meta">
        <span class="lvl">${'★'.repeat(song.level)}${'☆'.repeat(5 - song.level)}</span>
        <span>${song.bpm} BPM</span><span>${song.key}</span><span>${songLengthText(song)}</span>
      </div>
      ${best ? `<div class="song-best">Best: ${best.rank} · ${best.score.toLocaleString()}</div>` : ''}`;
    card.onclick = () => { S.songIndex = i; store('song', i); renderSongs(); renderParts(); };
    list.appendChild(card);
  });
  const c = S.custom;
  const card = document.createElement('div');
  card.className = 'song-card custom-card' + (isCustomSelected() ? ' selected' : '');
  card.style.setProperty('--accent', '#38d9a9');
  const counts = PARTS.map((p) => (c.notes[p] || []).length);
  card.innerHTML = `
    <h3>+ Your song</h3>
    <p>${noteCount(c) ? c.title : 'Load your own track and record a chart'}</p>
    <div class="song-meta">
      <span>${S.audio ? '♪ ' + S.audio.name : 'No audio loaded'}</span>
      <span>${noteCount(c) ? `notes ${counts.join(' / ')}` : 'no notes yet'}</span>
    </div>`;
  card.onclick = () => { S.songIndex = SONGS.length; store('song', S.songIndex); renderSongs(); renderParts(); };
  list.appendChild(card);
  renderCustom();
  sendHostSong();
}

function setStatus(text, kind = '') {
  const el = $('cp-status');
  el.textContent = text;
  el.className = 'cp-note ' + kind;
}

function renderCustom() {
  const panel = $('custom-panel');
  panel.classList.toggle('hidden', !isCustomSelected());
  if (!isCustomSelected()) return;
  const c = S.custom;
  $('cp-title').value = c.title;
  $('cp-bpm').value = c.bpm;
  $('cp-glove-sounds').checked = c.gloveSounds;
  if (document.activeElement !== $('cp-lyrics')) $('cp-lyrics').value = c.lyricsText;
  const sel = $('cp-sounds');
  sel.innerHTML = SONGS.map((x) => `<option value="${x.id}">${x.title}</option>`).join('');
  sel.value = c.soundsFrom;
  $('cp-audio-name').textContent = S.audio
    ? `♪ ${S.audio.name} (${Math.floor(S.audio.duration / 60)}:${String(Math.round(S.audio.duration % 60)).padStart(2, '0')})`
    : (c.audioName ? `Load "${c.audioName}" again to play this chart` : 'No audio loaded');
  const counts = PARTS.map((p) => `${PART_INFO[p].name} ${(c.notes[p] || []).length}`).join(' · ');
  const timed = (c.lyrics || []).filter((l) => l.t != null).length;
  if (!$('cp-status').dataset.sticky) setStatus(`Chart: ${counts}${timed ? ` · ${timed} timed lyric lines` : ''}`);
}

function bindCustom() {
  $('cp-audio').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setStatus('Loading audio…');
    try {
      const synth = ensureSynth();
      const buffer = await synth.decode(await file.arrayBuffer());
      S.audio = { buffer, name: file.name, duration: buffer.duration };
      S.custom.audioName = file.name;
      if (!S.custom.title || S.custom.title === 'My song') S.custom.title = file.name.replace(/\.[^.]+$/, '');
      saveCustom();
      $('cp-status').dataset.sticky = '';
      renderSongs();
    } catch (err) {
      setStatus('Could not read that file. Try an MP3, M4A or WAV.', 'warn');
    }
    e.target.value = '';
  };
  $('cp-title').oninput = (e) => { S.custom.title = e.target.value; saveCustom(); };
  $('cp-title').onchange = () => renderSongs();
  $('cp-bpm').oninput = (e) => { const v = +e.target.value; if (v >= 40 && v <= 240) { S.custom.bpm = v; saveCustom(); } };
  $('cp-sounds').onchange = (e) => { S.custom.soundsFrom = e.target.value; saveCustom(); renderParts(); };
  $('cp-glove-sounds').onchange = (e) => { S.custom.gloveSounds = e.target.checked; saveCustom(); };
  $('cp-lyrics').oninput = (e) => {
    const lines = e.target.value.split('\n').map((x) => x.trim()).filter(Boolean);
    const old = S.custom.lyrics || [];
    S.custom.lyricsText = e.target.value;
    S.custom.lyrics = lines.map((text, i) => ({ text, t: old[i] ? old[i].t : null }));
    saveCustom();
  };
  $('cp-record').onclick = startRecording;
  $('cp-export').onclick = () => {
    const blob = new Blob([JSON.stringify(S.custom, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (S.custom.title || 'chart').replace(/[^\w-]+/g, '_') + '.gloveband.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  $('cp-import').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!data.notes) throw new Error('no notes');
      S.custom = Object.assign(defaultCustom(), data);
      saveCustom();
      $('cp-status').dataset.sticky = '';
      renderSongs();
      renderParts();
    } catch (err) {
      setStatus('That file is not a Glove Band chart.', 'warn');
    }
    e.target.value = '';
  };
  $('cp-clear').onclick = () => {
    if (!window.confirm('Clear all recorded notes and lyric timings for your song?')) return;
    S.custom.notes = { melody: [], chord: [], rhythm: [] };
    S.custom.lyrics = (S.custom.lyrics || []).map((l) => ({ text: l.text, t: null }));
    saveCustom();
    renderSongs();
  };
}

function renderParts() {
  const song = currentSong();
  const list = $('part-list');
  list.innerHTML = '';
  for (const p of PARTS) {
    const info = PART_INFO[p];
    const glove = gloveFor(p);
    const mode = S.modes[p];
    let status = glove ? `● ${glove.name} connected (${glove.ip})` : 'No glove connected';
    if (mode === 'glove' && !glove) status = 'Waiting for a glove to connect…';
    const onPhones = coveredParts()[p];
    if (onPhones && mode === 'auto') status = `📱 Played on phones: ${onPhones.map(escapeHtml).join(', ')}`;
    const card = document.createElement('div');
    card.className = 'part-card';
    card.innerHTML = `
      <div class="part-head">
        <div class="part-icon" style="background:${info.color}">${info.icon}</div>
        <div><div class="part-name">${info.name}</div><div class="part-status ${glove ? 'live' : ''}">${status}</div></div>
      </div>
      <div class="modes">
        ${['glove', 'keys', 'auto'].map((m) => `<button data-m="${m}" class="${m === mode ? 'active' : ''}">${m.toUpperCase()}</button>`).join('')}
      </div>
      <div class="fingers">
        ${[0, 1, 2, 3, 4].map((l) => `
          <div class="finger" id="f-${p}-${l}" style="--c:${LANE_COLORS[l]}">
            <b>${noteLabel(song, p, l)}</b>
            <small>${FINGER_NAMES[l]}${mode === 'keys' ? ' · ' + info.keys[l].toUpperCase() : ''}</small>
            <i class="tap-count" id="c-${p}-${l}" title="Taps received">${S.tapCounts[p][l]}</i>
          </div>`).join('')}
      </div>
      <div class="last-tap ${S.lastTap[p] ? 'live' : ''}" id="last-${p}">${S.lastTap[p]
        ? `Last tap: ${FINGER_NAMES[S.lastTap[p].lane]} · strength ${Math.round(S.lastTap[p].vel * 100)}% · from ${S.lastTap[p].source === 'glove' ? 'glove' : 'keyboard'}`
        : 'Press a sensor: its finger lights up and the count goes up.'}</div>`;
    card.querySelectorAll('.modes button').forEach((b) => {
      b.onclick = () => { S.modes[p] = b.dataset.m; S.touched[p] = true; renderParts(); };
    });
    list.appendChild(card);
  }
}

function bindSettings() {
  const lat = $('latency'), sp = $('speed'), vol = $('volume');
  S.latencyMs = load('latency', 30); S.travel = load('speed', 1.8); S.volume = load('volume', 0.8);
  S.songIndex = Math.min(load('song', 0), SONGS.length);
  S.custom = Object.assign(defaultCustom(), load('custom', {}));
  lat.value = S.latencyMs; sp.value = S.travel; vol.value = S.volume;
  const show = () => {
    $('lat-out').textContent = `${S.latencyMs} ms`;
    $('speed-out').textContent = `${S.travel.toFixed(1)} s`;
    $('vol-out').textContent = `${Math.round(S.volume * 100)}%`;
  };
  lat.oninput = () => { S.latencyMs = +lat.value; store('latency', S.latencyMs); show(); };
  sp.oninput = () => { S.travel = +sp.value; store('speed', S.travel); show(); };
  vol.oninput = () => { S.volume = +vol.value; store('volume', S.volume); if (S.synth) S.synth.setVolume(S.volume); show(); };
  show();
  bindCustom();
  $('test-sound').onclick = testSound;
  $('sound-pill').onclick = () => ensureSynth();
  $('sound-gate').onclick = () => ensureSynth();
  updateSoundState();
  $('play-btn').onclick = startGame;
  $('again-btn').onclick = startGame;
  loadJoinInfo();
  $('menu-btn').onclick = showLobby;
}

function showLobby() {
  S.screen = 'lobby';
  updateSoundState();
  $('results').classList.add('hidden');
  $('lobby').classList.remove('hidden');
  renderSongs();
  renderParts();
  renderPhones();
}

// ------------------------------------------------------------------ game flow
function newStats() {
  return { score: 0, combo: 0, maxCombo: 0, accSum: 0, judged: 0, PERFECT: 0, GREAT: 0, GOOD: 0, MISS: 0, mult: 1 };
}

function startGame() {
  const synth = ensureSynth();
  const song = currentSong();
  if (song.custom) {
    $('cp-status').dataset.sticky = '1';
    if (!S.audio) { showLobby(); setStatus('Load your audio file first (♪ Load your audio file).', 'warn'); return; }
    if (!noteCount(S.custom)) { showLobby(); setStatus('Record some notes first: press ● RECORD CHART and tap along.', 'warn'); return; }
    $('cp-status').dataset.sticky = '';
  }
  const chart = buildChart(song);
  const modes = { ...S.modes };
  const beat = chart.beat;
  const off = chart.offset || 0;
  const phonesNow = (S.ws && S.ws.readyState === 1 && S.clock.ready) ? bandPhones() : [];
  const covered = phonesNow.length ? coveredParts() : {};
  for (const p of PARTS) if (modes[p] === 'auto' && covered[p]) modes[p] = 'phone';
  const lead = (phonesNow.length ? 1.6 : 0.5) + Math.max(0, 4 * beat - off);

  const events = [];
  for (let i = 4; i >= 1; i--) events.push({ type: 'click', t: off - i * beat, accent: i === 4 });
  for (const b of chart.backing) events.push(b);
  for (const p of PARTS) {
    if (modes[p] !== 'auto' || song.muteGloves) continue;
    for (const n of chart.notes[p]) events.push({ type: 'auto', part: p, lane: n.lane, t: n.t });
  }
  events.sort((a, b) => a.t - b.t);

  S.game = {
    song, chart, modes, events, evIdx: 0,
    start: synth.now + lead,
    band: phonesNow.length > 0,
    bandPhones: phonesNow.map((p) => ({ cid: p.cid, name: p.name, color: p.color, parts: phonePartsOf(p) })),
    cursor: { melody: 0, chord: 0, rhythm: 0 },
    autoIdx: { melody: 0, chord: 0, rhythm: 0 },
    stats: { melody: newStats(), chord: newStats(), rhythm: newStats() },
    popups: {},
    flash: { melody: [0, 0, 0, 0, 0], chord: [0, 0, 0, 0, 0], rhythm: [0, 0, 0, 0, 0] },
    bandCombo: 0, bandMax: 0, shownScore: 0,
    sectionIdx: -1, banner: null, done: false,
  };
  S.particles = [];
  S.phoneScores = {};
  S.phoneResults = {};
  S.bandFeed = [];
  if (S.game.band) {
    const msg = { type: 'start', song: song.id, title: song.title, at: S.clock.serverNow() + lead,
      audioLatency: synth.outputLatency, travel: S.travel };
    if (song.custom) {
      const c = S.custom;
      msg.custom = { notes: c.notes, offset: c.offset || 0, sections: c.sections || [], bpm: c.bpm, soundsFrom: c.soundsFrom, title: c.title };
      msg.audioDuration = song.audioDuration;
    }
    sendWs(msg);
  }
  S.screen = 'playing';
  updateSoundState();
  if (document.activeElement) document.activeElement.blur();
  $('lobby').classList.add('hidden');
  $('results').classList.add('hidden');
  clearInterval(S.scheduler);
  S.scheduler = setInterval(schedule, 25);
  schedule();
}

function stopMusic() {
  if (S.game && S.game.musicSrc) { try { S.game.musicSrc.stop(); } catch (e) { /* already stopped */ } S.game.musicSrc = null; }
}

function quitToLobby() {
  clearInterval(S.scheduler);
  stopMusic();
  if (S.game && S.game.band) sendWs({ type: 'stop' });
  S.game = null;
  showLobby();
}

function songTime() { return S.synth.now - S.game.start - S.synth.outputLatency; }

/** Queue backing-band and auto-play sounds slightly ahead on the audio clock. */
function schedule() {
  const g = S.game;
  if (!g) return;
  const synth = S.synth;
  const now = synth.now;
  const horizon = now + 0.2;
  while (g.evIdx < g.events.length) {
    const ev = g.events[g.evIdx];
    const at = g.start + ev.t;
    if (at > horizon) break;
    g.evIdx++;
    if (at < now - 0.05) continue;
    const when = Math.max(at, now);
    if (ev.type === 'click') synth.click(when, ev.accent);
    else if (ev.type === 'pad') synth.pad(ev.voicing, when, ev.dur);
    else if (ev.type === 'choir') synth.choir(ev.voicing, when, ev.dur);
    else if (ev.type === 'impact') synth.impact(when);
    else if (ev.type === 'riser') synth.riser(when, ev.dur);
    else if (ev.type === 'roll') synth.drum(1, when, ev.vel, synth.backingBus);
    else if (ev.type === 'music') { if (S.audio && S.audio.buffer) g.musicSrc = synth.music(S.audio.buffer, when); }
    else if (ev.type === 'bass') synth.bass(ev.midi, when, ev.dur);
    else if (ev.type === 'hat') synth.hat(when, ev.vel);
    else if (ev.type === 'auto') synth.play(g.song, ev.part, ev.lane, when, 0.7, synth.playerBus);
  }
}

function handleGameTap(part, lane, vel, source) {
  const g = S.game;
  if (!g.song.muteGloves) S.synth.play(g.song, part, lane, S.synth.now, vel, S.synth.playerBus);
  g.flash[part][lane] = 1;
  if (g.modes[part] === 'auto' || g.modes[part] === 'phone') return;

  const t = songTime() - (source === 'glove' ? S.latencyMs / 1000 : 0);
  const notes = g.chart.notes[part];
  let best = null, bestD = Infinity;
  for (let i = g.cursor[part]; i < notes.length; i++) {
    const n = notes[i];
    if (n.t - t > GOOD_WIN) break;
    if (n.judged || n.lane !== lane) continue;
    const d = Math.abs(n.t - t);
    if (d < bestD) { best = n; bestD = d; }
  }
  if (!best || bestD > GOOD_WIN) return; // a free note: sounds, but no score change
  const judge = JUDGES.find((j) => bestD <= j.win);
  registerHit(part, best, judge, t - best.t);
}

function registerHit(part, note, judge, delta) {
  const g = S.game;
  const st = g.stats[part];
  note.judged = judge.name;
  st[judge.name]++;
  st.judged++;
  st.combo++;
  st.maxCombo = Math.max(st.maxCombo, st.combo);
  st.mult = 1 + Math.min(3, Math.floor(st.combo / 10));
  st.score += judge.score * st.mult;
  st.accSum += judge.acc;
  g.bandCombo++;
  g.bandMax = Math.max(g.bandMax, g.bandCombo);
  const sub = judge.name === 'PERFECT' ? '' : (delta < 0 ? 'EARLY' : 'LATE');
  g.popups[part] = { text: judge.name, color: judge.color, sub, at: performance.now() };
  const p = panelFor(part);
  if (p) burst(p.x + (note.lane + 0.5) * p.laneW, p.hitY, LANE_COLORS[note.lane], judge.name === 'PERFECT' ? 18 : 10, judge.name === 'PERFECT');
}

function registerMiss(part, note) {
  const g = S.game;
  const st = g.stats[part];
  note.judged = 'MISS';
  st.MISS++;
  st.judged++;
  st.combo = 0;
  st.mult = 1;
  g.bandCombo = 0;
  g.popups[part] = { text: 'MISS', color: MISS_COLOR, sub: '', at: performance.now() };
}

function update() {
  const g = S.game;
  const t = songTime();
  for (const p of PARTS) {
    const notes = g.chart.notes[p];
    if (g.modes[p] === 'auto' || g.modes[p] === 'phone') {
      while (g.autoIdx[p] < notes.length && notes[g.autoIdx[p]].t <= t) {
        const n = notes[g.autoIdx[p]++];
        n.judged = 'AUTO';
        if (g.modes[p] === 'phone') continue;
        g.flash[p][n.lane] = 0.8;
        const pn = panelFor(p);
        if (pn) burst(pn.x + (n.lane + 0.5) * pn.laneW, pn.hitY, LANE_COLORS[n.lane], 5, false);
      }
    }
    while (g.cursor[p] < notes.length) {
      const n = notes[g.cursor[p]];
      if (n.judged) { g.cursor[p]++; continue; }
      if (n.t < t - GOOD_WIN) { registerMiss(p, n); g.cursor[p]++; continue; }
      break;
    }
    for (let l = 0; l < 5; l++) g.flash[p][l] = Math.max(0, g.flash[p][l] - 0.08);
  }
  // section banner
  const secs = g.chart.sections;
  let si = -1;
  for (let i = 0; i < secs.length; i++) if (t >= secs[i].t) si = i;
  if (si !== g.sectionIdx) {
    g.sectionIdx = si;
    if (si >= 0) g.banner = { text: secs[si].name.toUpperCase(), at: performance.now() };
  }
  if (!g.done && t > g.chart.duration + 1.5) { g.done = true; finish(); }
}

// ------------------------------------------------------------------ results

function finish() {
  clearInterval(S.scheduler);
  stopMusic();
  S.screen = 'results';
  updateSoundState();
  renderResults(true);
}

function renderResults(first) {
  const g = S.game;
  const players = PARTS.filter((p) => g.modes[p] !== 'auto' && g.modes[p] !== 'phone' && g.chart.notes[p].length > 0);
  let accSum = 0, total = 0, score = 0, fullCombo = players.length > 0;
  const cards = players.map((p) => {
    const st = g.stats[p];
    const n = g.chart.notes[p].length;
    const acc = n ? st.accSum / n : 0;
    accSum += st.accSum; total += n; score += st.score;
    if (st.MISS > 0) fullCombo = false;
    const glove = g.modes[p] === 'glove' ? gloveFor(p) : null;
    const who = `${PART_INFO[p].icon} ${PART_INFO[p].name}${glove ? ' · ' + glove.name : g.modes[p] === 'keys' ? ' · Keys' : ''}`;
    return resultCard(who, rankFor(acc), st.score, acc, st, st.maxCombo);
  });
  const phones = g.band ? g.bandPhones : [];
  for (const ph of phones) {
    const r = S.phoneResults[ph.cid];
    if (!r) {
      cards.push(`<div class="res-card waiting"><div class="top"><div class="who">📱 ${escapeHtml(ph.name)}</div></div><p>Waiting for this phone's score…</p></div>`);
      fullCombo = false;
      continue;
    }
    const hands = (r.hands || []).map((h) => (PART_INFO[h.part] ? PART_INFO[h.part].name : h.part)).join(' + ');
    accSum += (r.acc || 0) * (r.total || 0); total += r.total || 0; score += r.score || 0;
    if ((r.MISS || 0) > 0) fullCombo = false;
    cards.push(resultCard(`📱 ${escapeHtml(r.name)} <small>${hands}</small>`, r.rank || rankFor(r.acc || 0), r.score || 0, r.acc || 0, r, r.maxCombo || 0, r.color));
  }
  const count = players.length + phones.length;

  const acc = total ? accSum / total : 0;
  const rank = count ? rankFor(acc) : '—';
  $('res-song').textContent = g.song.title;
  $('res-title').textContent = count ? RANK_TITLES[rank] : 'Demo finished';
  const rEl = $('res-rank');
  rEl.textContent = rank;
  rEl.className = 'rank-letter rank-' + rank;
  if (first) { rEl.style.animation = 'none'; void rEl.offsetWidth; rEl.style.animation = ''; }
  const stars = STARS[rank] || 0;
  $('res-stars').innerHTML = [0, 1, 2, 3, 4].map((i) => `<span class="${i < stars ? 'on' : ''}" style="animation-delay:${first ? 0.5 + i * 0.12 : 0}s">★</span>`).join('');
  $('res-score').textContent = score.toLocaleString();
  $('res-acc').textContent = count ? `Band accuracy ${(acc * 100).toFixed(1)}%${players.length ? ` · best band combo ${g.bandMax}` : ''}` : 'Set a part to GLOVE or KEYS to be scored';
  const badges = [];
  if (fullCombo) badges.push('<span class="badge">FULL COMBO</span>');
  if (count >= 2) badges.push(`<span class="badge alt">${count}-PLAYER BAND</span>`);
  if (phones.length) badges.push(`<span class="badge alt">📱 ${phones.length} PHONE${phones.length > 1 ? 'S' : ''}</span>`);
  $('res-badges').innerHTML = badges.join('');
  $('res-players').innerHTML = cards.join('');
  $('results').classList.remove('hidden');

  if (first && count) {
    const prev = load('best.' + g.song.id, null);
    if (!prev || score > prev.score) store('best.' + g.song.id, { score, rank });
  }
  if (first && (rank === 'S' || rank === 'A')) confetti(rank === 'S' ? 160 : 90);
}

function resultCard(who, r, score, acc, st, maxCombo, color) {
  return `<div class="res-card"${color ? ` style="border-color:${escapeHtml(color)}"` : ''}>
      <div class="top"><div class="who">${who}</div><div class="mini-rank rank-${r}">${r}</div></div>
      <table>
        <tr><td>Score</td><td>${score.toLocaleString()}</td></tr>
        <tr><td>Accuracy</td><td>${(acc * 100).toFixed(1)}%</td></tr>
        <tr><td style="color:${JUDGES[0].color}">Perfect</td><td>${st.PERFECT || 0}</td></tr>
        <tr><td style="color:${JUDGES[1].color}">Great</td><td>${st.GREAT || 0}</td></tr>
        <tr><td style="color:${JUDGES[2].color}">Good</td><td>${st.GOOD || 0}</td></tr>
        <tr><td style="color:${MISS_COLOR}">Miss</td><td>${st.MISS || 0}</td></tr>
        <tr><td>Max combo</td><td>${maxCombo}</td></tr>
      </table></div>`;
}

// ------------------------------------------------------------------ effects
function burst(x, y, color, count, stars) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 120 + Math.random() * 260;
    S.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 120, life: 0, max: 0.5 + Math.random() * 0.4,
      color, size: stars ? 5 + Math.random() * 4 : 2 + Math.random() * 3, star: stars && i % 2 === 0 });
  }
}

function confetti(count) {
  const colors = ['#ffd24a', '#ff4f8b', '#3ee6ff', '#4dff9a', '#b48cff'];
  for (let i = 0; i < count; i++) {
    S.particles.push({ x: Math.random() * W, y: -20 - Math.random() * H * 0.5, vx: (Math.random() - 0.5) * 80, vy: 80 + Math.random() * 160,
      life: 0, max: 4 + Math.random() * 2, color: colors[i % colors.length], size: 4 + Math.random() * 5, star: i % 3 === 0, confetti: true });
  }
}

function stepParticles(dt) {
  for (const p of S.particles) {
    p.life += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += (p.confetti ? 40 : 520) * dt;
  }
  S.particles = S.particles.filter((p) => p.life < p.max && p.y < H + 40);
}

function drawParticles() {
  for (const p of S.particles) {
    const a = Math.max(0, 1 - p.life / p.max);
    ctx.globalAlpha = a;
    ctx.fillStyle = p.color;
    if (p.star) drawStar(p.x, p.y, p.size, p.size * 0.45, p.life * 6);
    else { ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill(); }
  }
  ctx.globalAlpha = 1;
}

function drawStar(x, y, r1, r2, rot = 0) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? r2 : r1;
    const a = rot + (i * Math.PI) / 5 - Math.PI / 2;
    ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ------------------------------------------------------------------ drawing
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.floor(W * dpr); canvas.height = Math.floor(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (!S.stars.length) {
    for (let i = 0; i < 160; i++) S.stars.push({ x: Math.random(), y: Math.random(), z: 0.2 + Math.random() * 0.8 });
  }
}

function beatPulse() {
  if (!S.game || S.screen !== 'playing') return 0;
  const t = songTime();
  const tb = t - (S.game.chart.offset || 0);
  if (tb < -4 * S.game.chart.beat) return 0;
  const frac = ((tb / S.game.chart.beat) % 1 + 1) % 1;
  return Math.pow(1 - frac, 4);
}

function drawBackground(dt) {
  const pulse = beatPulse();
  const grd = ctx.createLinearGradient(0, 0, 0, H);
  grd.addColorStop(0, '#0b0620');
  grd.addColorStop(1, '#1d0b3f');
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, W, H);

  const glow = ctx.createRadialGradient(W / 2, H * 0.95, 10, W / 2, H * 0.95, H * (0.7 + 0.08 * pulse));
  glow.addColorStop(0, `rgba(155, 80, 255, ${0.28 + 0.25 * pulse})`);
  glow.addColorStop(1, 'rgba(155, 80, 255, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = '#ffffff';
  for (const s of S.stars) {
    s.y += dt * 0.03 * s.z * (1 + pulse * 3);
    if (s.y > 1) { s.y -= 1; s.x = Math.random(); }
    ctx.globalAlpha = 0.25 + 0.6 * s.z;
    ctx.fillRect(s.x * W, s.y * H, 1.6 * s.z + 0.4, 1.6 * s.z + 0.4);
  }
  ctx.globalAlpha = 1;

  // synthwave floor grid
  ctx.strokeStyle = `rgba(255, 79, 139, ${0.12 + 0.12 * pulse})`;
  ctx.lineWidth = 1;
  const horizon = H * 0.62;
  for (let i = -12; i <= 12; i++) {
    ctx.beginPath();
    ctx.moveTo(W / 2 + i * 30, horizon);
    ctx.lineTo(W / 2 + i * W * 0.18, H);
    ctx.stroke();
  }
  const shift = (performance.now() / 1000) % 1;
  for (let i = 0; i < 10; i++) {
    const f = Math.pow((i + shift) / 10, 2);
    const y = horizon + f * (H - horizon);
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }
}

let panels = [];
function layout() {
  const gap = Math.max(12, Math.min(26, W * 0.02));
  const board = S.game && S.game.band ? Math.min(230, W * 0.2) : 0;   // room for the phone scoreboard
  const pw = Math.min(330, (W - 40 - gap * 2 - board) / 3);
  const total = pw * 3 + gap * 2;
  const x0 = board + (W - board - total) / 2;
  const top = S.game && S.game.chart.lyrics && S.game.chart.lyrics.length ? 124 : 96;
  const hitY = H - 96;
  panels = PARTS.map((part, i) => ({ part, x: x0 + i * (pw + gap), w: pw, laneW: pw / 5, top, hitY }));
  return { x0, total, top, hitY };
}
function panelFor(part) { return panels.find((p) => p.part === part); }

function drawGame() {
  const g = S.game;
  const t = songTime();
  const L = layout();

  // ---------- HUD
  ctx.textAlign = 'center';
  ctx.fillStyle = '#f3efff';
  ctx.font = '800 22px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(g.song.title, W / 2, 32);
  const sec = g.chart.sections[Math.max(0, g.sectionIdx)];
  ctx.font = '600 12px "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = '#a99fd0';
  ctx.fillText(t < 0 ? 'GET READY' : (sec ? sec.name.toUpperCase() : ''), W / 2, 50);

  const barY = 64, barH = 6;
  ctx.fillStyle = 'rgba(255,255,255,0.1)';
  roundRect(L.x0, barY, L.total, barH, 3); ctx.fill();
  const prog = Math.max(0, Math.min(1, t / g.chart.duration));
  const pg = ctx.createLinearGradient(L.x0, 0, L.x0 + L.total, 0);
  pg.addColorStop(0, '#3ee6ff'); pg.addColorStop(0.5, '#ff4f8b'); pg.addColorStop(1, '#ffd24a');
  ctx.fillStyle = pg;
  roundRect(L.x0, barY, Math.max(barH, L.total * prog), barH, 3); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  for (const s of g.chart.sections) ctx.fillRect(L.x0 + (s.t / g.chart.duration) * L.total - 1, barY - 3, 2, barH + 6);

  const phoneTotal = g.band ? Object.values(S.phoneScores).reduce((s, x) => s + (x.score || 0), 0) : 0;
  const bandScore = PARTS.reduce((s, p) => s + g.stats[p].score, 0) + phoneTotal;
  g.shownScore += (bandScore - g.shownScore) * 0.15;
  ctx.textAlign = 'left';
  ctx.font = '600 11px "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = '#a99fd0';
  ctx.fillText('BAND SCORE', L.x0, 22);
  ctx.font = '900 26px "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(Math.round(g.shownScore).toLocaleString(), L.x0, 50);
  ctx.textAlign = 'right';
  ctx.font = '600 11px "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = '#a99fd0';
  ctx.fillText('BAND COMBO', L.x0 + L.total, 22);
  ctx.font = '900 26px "Segoe UI", system-ui, sans-serif';
  const combo = g.bandCombo + (g.band ? Object.values(S.phoneScores).reduce((s, x) => s + (x.combo || 0), 0) : 0);
  ctx.fillStyle = combo >= 20 ? '#ffd24a' : '#ffffff';
  ctx.fillText(String(combo), L.x0 + L.total, 50);

  for (const p of panels) drawPanel(p, t);
  drawLyrics(g.chart.lyrics, t, 90);
  if (g.band) { drawPhoneBoard(L); drawBandFeed(); }

  // ---------- count-in & banners
  const beat = g.chart.beat;
  const tc = t - (g.chart.offset || 0);
  ctx.textAlign = 'center';
  if (tc < 0) {
    const n = Math.ceil(-tc / beat);
    if (n <= 3) {
      const frac = 1 - ((-tc / beat) % 1);
      ctx.globalAlpha = 1 - frac * 0.6;
      ctx.font = `900 ${Math.round(120 + 60 * (1 - frac))}px "Segoe UI", system-ui, sans-serif`;
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = '#ff4f8b'; ctx.shadowBlur = 30;
      ctx.fillText(String(n), W / 2, H * 0.48);
      ctx.shadowBlur = 0; ctx.globalAlpha = 1;
    }
  } else if (tc < 0.7) {
    ctx.globalAlpha = 1 - tc / 0.7;
    ctx.font = `900 ${Math.round(110 + tc * 120)}px "Segoe UI", system-ui, sans-serif`;
    ctx.fillStyle = '#ffd24a';
    ctx.shadowColor = '#ffd24a'; ctx.shadowBlur = 40;
    ctx.fillText('GO!', W / 2, H * 0.48);
    ctx.shadowBlur = 0; ctx.globalAlpha = 1;
  }
  if (g.banner && tc > 0.7) {
    const age = (performance.now() - g.banner.at) / 1000;
    if (age < 1.6) {
      const x = W / 2 + (age < 0.3 ? (0.3 - age) * W * 2 : 0) - (age > 1.2 ? (age - 1.2) * W * 2 : 0);
      ctx.globalAlpha = Math.min(1, 2.2 - age * 1.3);
      ctx.font = '900 64px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.shadowColor = '#9b6bff'; ctx.shadowBlur = 30;
      ctx.fillText(g.banner.text, x, H * 0.4);
      ctx.shadowBlur = 0; ctx.globalAlpha = 1;
    }
  }
}

function drawPhoneBoard(L) {
  const g = S.game;
  const rows = g.bandPhones.map((ph) => ({ ...ph, live: S.phoneScores[ph.cid] || {} }))
    .sort((a, b) => (b.live.score || 0) - (a.live.score || 0));
  const w = Math.max(150, Math.min(220, L.x0 - 24));
  const x = 12;
  const y0 = L.top;
  const rowH = 46;
  ctx.fillStyle = 'rgba(10, 6, 30, 0.82)';
  roundRect(x, y0, w, 30 + rows.length * rowH, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(160,130,255,0.3)'; ctx.lineWidth = 1; ctx.stroke();
  ctx.textAlign = 'left';
  ctx.font = '800 11px "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = '#a99fd0';
  ctx.fillText('📱 PHONE PLAYERS', x + 12, y0 + 19);
  rows.forEach((r, i) => {
    const y = y0 + 30 + i * rowH;
    ctx.fillStyle = r.color;
    ctx.beginPath(); ctx.arc(x + 18, y + 14, 6, 0, Math.PI * 2); ctx.fill();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 14px "Segoe UI", system-ui, sans-serif';
    ctx.fillText((r.live.fever ? '🔥 ' : '') + r.name.slice(0, 14), x + 30, y + 19);
    ctx.font = '600 10px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#a99fd0';
    const acc = r.live.judged ? ` · ${Math.round((r.live.acc || 0) * 100)}%` : '';
    ctx.fillText(`${r.parts.map((p) => PART_INFO[p].name).join(' + ')}${acc}`, x + 30, y + 34);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 15px "Segoe UI", system-ui, sans-serif';
    ctx.fillText((r.live.score || 0).toLocaleString(), x + w - 12, y + 19);
    ctx.font = '700 10px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = (r.live.combo || 0) >= 20 ? '#ffd24a' : '#a99fd0';
    ctx.fillText(`${r.live.combo || 0}× combo`, x + w - 12, y + 34);
  });
}

function drawPanel(p, t) {
  const g = S.game;
  const info = PART_INFO[p.part];
  const mode = g.modes[p.part];
  const st = g.stats[p.part];
  const pulse = beatPulse();

  // panel body
  ctx.fillStyle = 'rgba(10, 6, 30, 0.72)';
  roundRect(p.x, p.top, p.w, p.hitY - p.top + 56, 14); ctx.fill();
  ctx.strokeStyle = info.color + '66';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // header
  ctx.textAlign = 'left';
  ctx.fillStyle = info.color;
  ctx.font = '900 16px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(`${info.icon} ${info.name.toUpperCase()}`, p.x + 12, p.top + 24);
  const glove = gloveFor(p.part);
  const onPhones = mode === 'phone' ? g.bandPhones.filter((ph) => ph.parts.includes(p.part)).map((ph) => ph.name) : [];
  const tag = mode === 'auto' ? 'AUTO' : mode === 'phone' ? `ON PHONES: ${onPhones.join(', ').toUpperCase()}`
    : mode === 'keys' ? 'KEYS' : (glove ? glove.name.toUpperCase() : 'NO GLOVE');
  ctx.font = '700 10px "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = '#a99fd0';
  ctx.fillText(tag, p.x + 12, p.top + 40);
  ctx.textAlign = 'right';
  ctx.font = '900 16px "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = '#ffffff';
  if (mode !== 'phone') ctx.fillText(st.score.toLocaleString(), p.x + p.w - 12, p.top + 24);
  if (mode !== 'auto' && mode !== 'phone') {
    ctx.font = '800 11px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = st.mult > 1 ? '#ffd24a' : '#a99fd0';
    ctx.fillText(`×${st.mult}`, p.x + p.w - 12, p.top + 40);
  }

  const laneTop = p.top + 52;
  // lanes
  for (let l = 0; l < 5; l++) {
    const lx = p.x + l * p.laneW;
    const f = g.flash[p.part][l];
    if (f > 0) {
      const lg = ctx.createLinearGradient(0, laneTop, 0, p.hitY);
      lg.addColorStop(0, 'rgba(0,0,0,0)');
      lg.addColorStop(1, hexA(LANE_COLORS[l], 0.35 * f));
      ctx.fillStyle = lg;
      ctx.fillRect(lx + 1, laneTop, p.laneW - 2, p.hitY - laneTop);
    }
    if (l > 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fillRect(lx, laneTop, 1, p.hitY - laneTop + 40);
    }
  }

  // hit line
  ctx.fillStyle = hexA(info.color, 0.5 + 0.5 * pulse);
  ctx.shadowColor = info.color; ctx.shadowBlur = 10 + 12 * pulse;
  ctx.fillRect(p.x + 6, p.hitY - 1.5, p.w - 12, 3);
  ctx.shadowBlur = 0;

  // receptors
  ctx.textAlign = 'center';
  for (let l = 0; l < 5; l++) {
    const cx = p.x + (l + 0.5) * p.laneW;
    const f = g.flash[p.part][l];
    const r = Math.min(p.laneW * 0.36, 20) * (1 + 0.15 * f);
    ctx.beginPath(); ctx.arc(cx, p.hitY, r, 0, Math.PI * 2);
    ctx.fillStyle = f > 0 ? hexA(LANE_COLORS[l], 0.35 + 0.5 * f) : 'rgba(20,10,46,0.9)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = LANE_COLORS[l];
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 11px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(mode === 'keys' ? info.keys[l].toUpperCase() : FINGER_NAMES[l][0], cx, p.hitY + 4);
    ctx.fillStyle = '#a99fd0';
    ctx.font = '600 9px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(FINGER_NAMES[l].toUpperCase(), cx, p.hitY + 36);
  }

  // notes
  const span = p.hitY - laneTop;
  const notes = g.chart.notes[p.part];
  const noteH = 22;
  ctx.textAlign = 'center';
  ctx.font = '800 12px "Segoe UI", system-ui, sans-serif';
  for (let i = Math.max(0, g.cursor[p.part] - 8); i < notes.length; i++) {
    const n = notes[i];
    const dt = n.t - t;
    if (dt > S.travel) break;
    if (n.judged && n.judged !== 'MISS') continue;
    if (dt < -0.25) continue;
    const y = p.hitY - (dt / S.travel) * span;
    const x = p.x + n.lane * p.laneW + p.laneW * 0.09;
    const w = p.laneW * 0.82;
    const c = LANE_COLORS[n.lane];
    ctx.globalAlpha = n.judged === 'MISS' ? 0.25 : (mode === 'auto' || mode === 'phone' ? 0.6 : 1);
    const ng = ctx.createLinearGradient(0, y - noteH / 2, 0, y + noteH / 2);
    ng.addColorStop(0, '#ffffff');
    ng.addColorStop(0.35, c);
    ng.addColorStop(1, hexA(c, 0.8));
    ctx.fillStyle = ng;
    ctx.shadowColor = c; ctx.shadowBlur = 14;
    roundRect(x, y - noteH / 2, w, noteH, 7); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#140a2e';
    ctx.fillText(noteLabel(g.song, p.part, n.lane), x + w / 2, y + 4.5);
  }
  ctx.globalAlpha = 1;

  if (mode === 'auto' || mode === 'phone') {
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.font = '900 44px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(mode === 'phone' ? 'PHONES' : 'AUTO', p.x + p.w / 2, p.top + (p.hitY - p.top) / 2);
    return;
  }

  // combo
  const cx = p.x + p.w / 2;
  if (st.combo >= 3) {
    const hot = st.combo >= 30;
    ctx.font = `900 ${hot ? 40 : 34}px "Segoe UI", system-ui, sans-serif`;
    ctx.fillStyle = hot ? '#ffd24a' : '#ffffff';
    ctx.shadowColor = hot ? '#ff7a00' : info.color; ctx.shadowBlur = hot ? 24 : 12;
    ctx.globalAlpha = 0.9;
    ctx.fillText(String(st.combo), cx, p.hitY - 190);
    ctx.shadowBlur = 0;
    ctx.font = '800 11px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#a99fd0';
    ctx.fillText(hot ? '★ ON FIRE ★' : 'COMBO', cx, p.hitY - 172);
    ctx.globalAlpha = 1;
  }

  // judgement popup
  const pop = g.popups[p.part];
  if (pop) {
    const age = (performance.now() - pop.at) / 1000;
    if (age < 0.7) {
      const scale = 1 + 0.6 * Math.exp(-age * 14);
      ctx.globalAlpha = age < 0.45 ? 1 : 1 - (age - 0.45) / 0.25;
      ctx.save();
      ctx.translate(cx, p.hitY - 120);
      ctx.scale(scale, scale);
      ctx.font = '900 26px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = pop.color;
      ctx.shadowColor = pop.color; ctx.shadowBlur = 18;
      ctx.fillText(pop.text, 0, 0);
      ctx.shadowBlur = 0;
      if (pop.sub) {
        ctx.font = '800 11px "Segoe UI", system-ui, sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.fillText(pop.sub, 0, 18);
      }
      ctx.restore();
      ctx.globalAlpha = 1;
    }
  }
}

function drawLyrics(lyrics, t, y) {
  if (!lyrics || !lyrics.length) return;
  let i = -1;
  for (let k = 0; k < lyrics.length; k++) if (lyrics[k].t != null && lyrics[k].t <= t) i = k;
  ctx.textAlign = 'center';
  if (i >= 0) {
    ctx.font = '800 19px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = '#9b6bff'; ctx.shadowBlur = 12;
    ctx.fillText(lyrics[i].text, W / 2, y);
    ctx.shadowBlur = 0;
  }
  const next = lyrics[i + 1];
  if (next) {
    ctx.font = '600 13px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(243,239,255,0.45)';
    ctx.fillText(next.text, W / 2, y + 20);
  }
}

// ------------------------------------------------------------------ recording a chart
function startRecording() {
  const synth = ensureSynth();
  const c = S.custom;
  if (!S.audio) { setStatus('Load your audio file first (♪ Load your audio file).', 'warn'); $('cp-status').dataset.sticky = '1'; return; }
  const parts = PARTS.filter((p) => S.modes[p] !== 'auto');
  if (!parts.length && !(c.lyrics || []).length) {
    setStatus('Set at least one part to KEYS or GLOVE to record it (or type lyric lines to time them).', 'warn');
    $('cp-status').dataset.sticky = '1';
    return;
  }
  $('cp-status').dataset.sticky = '';
  const beat = 60 / (c.bpm || 120);
  const off = c.offset || 0;
  const start = synth.now + 0.5 + Math.max(0, 4 * beat - off);
  for (let i = 4; i >= 1; i--) synth.click(start + off - i * beat, i === 4);
  S.rec = {
    start, beat, parts, notes: [], flash: { melody: [0, 0, 0, 0, 0], chord: [0, 0, 0, 0, 0], rhythm: [0, 0, 0, 0, 0] },
    lines: (c.lyrics || []).map((l) => l.text), times: [], song: customSong(),
    src: synth.music(S.audio.buffer, start), duration: S.audio.duration,
  };
  S.screen = 'recording';
  updateSoundState();
  if (document.activeElement) document.activeElement.blur();
  $('lobby').classList.add('hidden');
}

function recTime() { return S.synth.now - S.rec.start - S.synth.outputLatency; }

function handleRecordTap(part, lane, vel, source) {
  const r = S.rec;
  if (!r.parts.includes(part)) return;
  if (S.custom.gloveSounds) S.synth.play(r.song, part, lane, S.synth.now, vel, S.synth.playerBus);
  const t = recTime() - (source === 'glove' ? S.latencyMs / 1000 : 0);
  r.flash[part][lane] = 1;
  if (t < 0) return;
  r.notes.push({ part, lane, t: Math.round(t * 1000) / 1000 });
}

function stampLyric() {
  const r = S.rec;
  if (r.times.length >= r.lines.length) return;
  r.times.push(Math.max(0, Math.round(recTime() * 1000) / 1000));
}

function stopRecording() {
  const r = S.rec;
  if (!r) return;
  try { r.src.stop(); } catch (e) { /* already stopped */ }
  const c = S.custom;
  const summary = [];
  for (const p of r.parts) {
    const mine = r.notes.filter((n) => n.part === p).sort((a, b) => a.t - b.t);
    const kept = [];
    for (const n of mine) {
      if (kept.some((k) => k.lane === n.lane && n.t - k.t < 0.04)) continue;
      kept.push({ t: n.t, lane: n.lane });
    }
    c.notes[p] = kept;
    summary.push(`${PART_INFO[p].name} ${kept.length}`);
  }
  if (r.times.length) {
    c.lyrics = r.lines.map((text, i) => ({ text, t: r.times[i] != null ? r.times[i] : (c.lyrics[i] ? c.lyrics[i].t : null) }));
  }
  saveCustom();
  S.rec = null;
  showLobby();
  const what = [summary.length ? `${summary.join(' · ')} notes` : '', r.times.length ? `${r.times.length} lyric lines` : ''].filter(Boolean).join(' and ');
  setStatus(`Recorded ${what || 'nothing'}. Press PLAY to try it.`, 'ok');
  $('cp-status').dataset.sticky = '1';
}

function drawRecording() {
  const r = S.rec;
  const t = recTime();
  if (t > r.duration + 0.5) { stopRecording(); return; }
  ctx.textAlign = 'center';
  const blink = Math.sin(performance.now() / 250) > 0;
  ctx.fillStyle = blink ? '#ff3b5c' : 'rgba(255,59,92,0.4)';
  ctx.beginPath(); ctx.arc(W / 2 - 92, 40, 9, 0, Math.PI * 2); ctx.fill();
  ctx.font = '900 26px "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText('RECORDING', W / 2 + 14, 49);
  ctx.font = '600 13px "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = '#a99fd0';
  const mmss = (x) => `${Math.floor(Math.max(0, x) / 60)}:${String(Math.floor(Math.max(0, x) % 60)).padStart(2, '0')}`;
  ctx.fillText(t < 0 ? `Starting in ${Math.ceil(((S.custom.offset || 0) - t) / r.beat)}…` : `${S.custom.title} · ${mmss(t)} / ${mmss(r.duration)}`, W / 2, 72);
  const bx = W * 0.2, bw = W * 0.6;
  ctx.fillStyle = 'rgba(255,255,255,0.1)'; roundRect(bx, 84, bw, 6, 3); ctx.fill();
  ctx.fillStyle = '#ff3b5c'; roundRect(bx, 84, Math.max(6, bw * Math.max(0, Math.min(1, t / r.duration))), 6, 3); ctx.fill();

  const rows = r.parts.length;
  const pw = Math.min(330, (W - 80) / 3);
  const gap = 22;
  const total = rows * pw + (rows - 1) * gap;
  const hitY = H - 120;
  r.parts.forEach((p, i) => {
    const x = (W - total) / 2 + i * (pw + gap);
    const laneW = pw / 5;
    ctx.fillStyle = 'rgba(10, 6, 30, 0.72)';
    roundRect(x, 130, pw, hitY - 130 + 70, 14); ctx.fill();
    ctx.strokeStyle = PART_INFO[p].color + '66'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.textAlign = 'left';
    ctx.font = '900 16px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = PART_INFO[p].color;
    ctx.fillText(`${PART_INFO[p].icon} ${PART_INFO[p].name.toUpperCase()}`, x + 12, 154);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`${r.notes.filter((n) => n.part === p).length} notes`, x + pw - 12, 154);
    ctx.textAlign = 'center';
    for (const n of r.notes) {
      if (n.part !== p) continue;
      const age = t - n.t;
      if (age < 0 || age > 2.5) continue;
      const y = hitY - age * ((hitY - 170) / 2.5);
      ctx.globalAlpha = 1 - age / 2.5;
      ctx.fillStyle = LANE_COLORS[n.lane];
      roundRect(x + n.lane * laneW + laneW * 0.12, y - 8, laneW * 0.76, 16, 6); ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (let l = 0; l < 5; l++) {
      const cx = x + (l + 0.5) * laneW;
      const f = r.flash[p][l];
      ctx.beginPath(); ctx.arc(cx, hitY, Math.min(laneW * 0.36, 20) * (1 + 0.15 * f), 0, Math.PI * 2);
      ctx.fillStyle = f > 0 ? hexA(LANE_COLORS[l], 0.35 + 0.5 * f) : 'rgba(20,10,46,0.9)';
      ctx.fill();
      ctx.lineWidth = 2.5; ctx.strokeStyle = LANE_COLORS[l]; ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 11px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(S.modes[p] === 'keys' ? PART_INFO[p].keys[l].toUpperCase() : FINGER_NAMES[l][0], cx, hitY + 4);
      ctx.fillStyle = '#a99fd0';
      ctx.font = '700 10px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(noteLabel(r.song, p, l), cx, hitY + 36);
      r.flash[p][l] = Math.max(0, f - 0.08);
    }
  });

  // lyrics: what was stamped last, and the line to stamp next
  ctx.textAlign = 'center';
  const done = r.times.length;
  if (done > 0) {
    ctx.font = '800 19px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(r.lines[done - 1], W / 2, 116);
  }
  ctx.font = '600 13px "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = '#a99fd0';
  const hint = r.lines.length
    ? (done < r.lines.length ? `SPACE when this line starts: "${r.lines[done]}"` : 'All lyric lines timed')
    : 'Tap along with the song';
  ctx.fillText(`${hint}   ·   ESC or ENTER: stop and save`, W / 2, H - 22);
}


// ------------------------------------------------------------------ main loop
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  drawBackground(dt);
  if (S.screen === 'playing' && S.game) {
    update();
    if (S.game) drawGame();
  } else if (S.screen === 'recording' && S.rec) {
    drawRecording();
  }
  stepParticles(dt);
  drawParticles();
  requestAnimationFrame(frame);
}

window.addEventListener('resize', resize);
resize();
bindSettings();
showLobby();
connect();
requestAnimationFrame(frame);
