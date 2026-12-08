// Glove Band song library.
//
// A song is plain data: tempo, the five sounds on each glove, and a list of sections.
// buildChart() turns it into timed notes for the three parts:
//   melody - each finger is one note
//   chord  - each finger is one whole chord
//   rhythm - thumb..pinky = kick, snare, hi-hat, tom, crash
//
// To add your own song, copy one entry in SONGS and change the labels, chords and
// sections. Patterns below are reused, or add your own as [beat, finger] lists.

const DRUM_LABELS = ['KICK', 'SNARE', 'HAT', 'TOM', 'CRASH'];

// Melody phrases: [beat within a 4-bar phrase (0-15.5), finger 0-4]
const MELODY_PATTERNS = {
  call:    [[0, 4], [2, 3], [4, 2], [6, 1], [8, 2], [10, 3], [12, 4]],
  verse:   [[0, 0], [1, 2], [2, 3], [3, 2], [4, 0], [6, 1], [7, 2], [8, 3], [9, 4], [10, 3], [11, 2], [12, 1], [14, 0]],
  anthem:  [[0, 4], [1, 4], [2, 3], [3, 4], [4, 2], [6, 2], [7, 3], [8, 4], [9, 3], [10, 2], [11, 1], [12, 2], [13, 1], [14, 0]],
  climb:   [[0, 0], [1, 1], [2, 2], [3, 3], [4, 4], [6, 3], [8, 2], [9, 3], [10, 4], [12, 3], [13, 2], [14, 1]],
  steps:   [[0, 0], [2, 1], [4, 2], [6, 3], [8, 4], [10, 3], [12, 2], [14, 0]],
  echo:    [[0, 2], [1, 2], [2, 4], [4, 3], [5, 3], [6, 1], [8, 2], [9, 2], [10, 4], [12, 3], [13, 1], [14, 0]],
  fade:    [[0, 4], [4, 3], [8, 2], [12, 0]],
  rest:    [],
};

// Chord rhythms: beats within one bar where the chord is played
const CHORD_PATTERNS = {
  hold:  [0],
  push:  [0, 2],
  drive: [0, 1.5, 2.5],
  none:  [],
};

// Drum grooves: [beat within one bar, finger]. "fill" replaces the last bar of a section.
const DRUM_PATTERNS = {
  heartbeat: { bar: [[0, 0], [1, 2], [2, 0], [3, 2]] },
  march:     { bar: [[0, 0], [1, 1], [2, 0], [3, 1]], crash: true },
  drive:     { bar: [[0, 0], [1, 1], [1.5, 0], [2, 0], [3, 1]], crash: true,
               fill: [[0, 0], [1, 1], [2, 3], [2.5, 3], [3, 3], [3.5, 3]] },
  anthem:    { bar: [[0, 0], [1, 1], [2, 0], [3, 1]], crash: true,
               fill: [[0, 0], [1, 1], [2, 3], [3, 3]] },
  simple:    { bar: [[0, 0], [2, 1]] },
  none:      { bar: [] },
};

const SONGS = [
  {
    id: 'legends',
    title: 'Legends Never Die',
    subtitle: 'Worlds anthem: full chord chart, arena rock sound',
    bpm: 140,
    key: 'E minor',
    level: 4,
    color: '#7c5cff',
    style: 'arena',
    melody: { labels: ['E', 'G', 'A', 'B', 'D'], midi: [76, 79, 81, 83, 86] },
    chord: {
      labels: ['Em', 'C', 'D', 'Am', 'E'],
      voicings: [[52, 55, 59, 64], [52, 55, 60, 64], [50, 54, 57, 62], [52, 57, 60, 64], [52, 56, 59, 64]],
      roots: [40, 36, 38, 45, 40],
    },
    // Chords the song uses that are not on a glove finger: the band plays them, the chord glove rests.
    backingChords: {
      Bm: { voicing: [50, 54, 59, 62], root: 35 },
      B:  { voicing: [51, 54, 59, 63], root: 35 },
    },
    sections: [
      { name: 'Intro',   feel: 'intro',  bars: 8,  prog: ['Em', 'C', 'D', 'Am'], mel: 'auto:half', chord: 'hold', drum: 'heartbeat' },
      { name: 'Chorus',  feel: 'chorus', bars: 10, prog: ['E', 'C', 'D', 'Am', 'E', 'C', 'D', 'Am', 'C', 'C'], mel: 'auto:push', chord: 'push', drum: 'anthem' },
      { name: 'Verse',   feel: 'verse',  bars: 12, prog: ['E', 'Em', 'C', 'D', 'E', 'Em', 'Am', 'Bm', 'C', 'Em', 'D', 'D'], mel: 'auto:half', chord: 'hold', drum: 'march' },
      { name: 'Chorus',  feel: 'chorus', bars: 10, prog: ['E', 'C', 'D', 'Am', 'E', 'C', 'D', 'Am', 'C', 'E'], mel: 'auto:push', chord: 'drive', drum: 'anthem' },
      { name: 'Verse',   feel: 'verse',  bars: 12, prog: ['C', 'D', 'Am', 'E', 'C', 'Em', 'D', 'Am', 'C', 'Em', 'D', 'Bm'], mel: 'auto:half', chord: 'hold', drum: 'march' },
      { name: 'Build',   feel: 'build',  bars: 4,  prog: ['C', 'Em', 'D', 'D'], mel: 'auto:quarter', chord: 'push', drum: 'march' },
      { name: 'Chorus',  feel: 'chorus', bars: 10, prog: ['E', 'C', 'D', 'Am', 'E', 'C', 'D', 'Am', 'C', 'E'], mel: 'auto:push', chord: 'drive', drum: 'anthem' },
      { name: 'Bridge',  feel: 'break',  bars: 8,  prog: ['D', 'Am', 'B', 'C', 'D', 'Em', 'B', 'B'], mel: 'auto:sparse', chord: 'hold', drum: 'heartbeat' },
      { name: 'Final Chorus', feel: 'chorus', bars: 10, prog: ['E', 'C', 'D', 'Am', 'E', 'C', 'D', 'Am', 'C', 'E'], mel: 'auto:push', chord: 'drive', drum: 'anthem' },
      { name: 'Outro',   feel: 'outro',  bars: 8,  prog: ['Em', 'C', 'D', 'Am', 'E', 'C', 'D', 'Am'], mel: 'auto:half', chord: 'hold', drum: 'simple' },
    ],
  },
  {
    id: 'rise',
    title: 'Rise of the Fallen',
    subtitle: 'Epic anthem in the spirit of esports finals',
    bpm: 84,
    key: 'A minor',
    level: 3,
    color: '#ff4f8b',
    melody: { labels: ['A', 'B', 'C', 'D', 'E'], midi: [69, 71, 72, 74, 76] },
    chord: {
      labels: ['Am', 'F', 'C', 'G', 'Em'],
      voicings: [[57, 60, 64, 69], [53, 57, 60, 65], [55, 60, 64, 67], [55, 59, 62, 67], [52, 55, 59, 64]],
      roots: [45, 41, 48, 43, 40],
    },
    sections: [
      { name: 'Intro',  bars: 4, prog: ['Am', 'F', 'C', 'G'], mel: 'call',   chord: 'hold',  drum: 'heartbeat' },
      { name: 'Verse',  bars: 8, prog: ['Am', 'F', 'C', 'G'], mel: 'verse',  chord: 'hold',  drum: 'march' },
      { name: 'Chorus', bars: 8, prog: ['F', 'G', 'Am', 'Am', 'F', 'G', 'C', 'Em'], mel: 'anthem', chord: 'push', drum: 'drive' },
      { name: 'Verse',  bars: 8, prog: ['Am', 'F', 'C', 'G'], mel: 'echo',   chord: 'hold',  drum: 'march' },
      { name: 'Chorus', bars: 8, prog: ['F', 'G', 'Am', 'Am', 'F', 'G', 'C', 'Em'], mel: 'anthem', chord: 'drive', drum: 'drive' },
      { name: 'Outro',  bars: 4, prog: ['F', 'G', 'Am', 'Am'], mel: 'fade',  chord: 'hold',  drum: 'heartbeat' },
    ],
  },
  {
    id: 'champions',
    title: 'Champions Rise',
    subtitle: 'Fast battle anthem, for when you are warmed up',
    bpm: 108,
    key: 'D minor',
    level: 4,
    color: '#ffb02e',
    melody: { labels: ['D', 'E', 'F', 'G', 'A'], midi: [62, 64, 65, 67, 69] },
    chord: {
      labels: ['Dm', 'Bb', 'F', 'C', 'Am'],
      voicings: [[50, 53, 57, 62], [50, 53, 58, 62], [53, 57, 60, 65], [52, 55, 60, 64], [52, 57, 60, 64]],
      roots: [38, 34, 41, 36, 33],
    },
    sections: [
      { name: 'Intro',  bars: 4, prog: ['Dm', 'Bb', 'F', 'C'], mel: 'rest',   chord: 'push',  drum: 'march' },
      { name: 'Verse',  bars: 8, prog: ['Dm', 'Bb', 'F', 'C'], mel: 'climb',  chord: 'hold',  drum: 'march' },
      { name: 'Chorus', bars: 8, prog: ['Bb', 'C', 'Dm', 'Dm', 'Bb', 'C', 'F', 'Am'], mel: 'anthem', chord: 'drive', drum: 'drive' },
      { name: 'Bridge', bars: 4, prog: ['Bb', 'F', 'C', 'Am'], mel: 'fade',   chord: 'hold',  drum: 'heartbeat' },
      { name: 'Chorus', bars: 8, prog: ['Bb', 'C', 'Dm', 'Dm', 'Bb', 'C', 'F', 'Am'], mel: 'anthem', chord: 'drive', drum: 'drive' },
      { name: 'Outro',  bars: 2, prog: ['Dm', 'Dm'], mel: 'rest', chord: 'hold', drum: 'simple' },
    ],
  },
  {
    id: 'firstlight',
    title: 'First Light',
    subtitle: 'Easy warm-up. Learn where your fingers go',
    bpm: 90,
    key: 'C major',
    level: 1,
    color: '#38d9a9',
    melody: { labels: ['C', 'D', 'E', 'F', 'G'], midi: [60, 62, 64, 65, 67] },
    chord: {
      labels: ['C', 'G', 'Am', 'F', 'Dm'],
      voicings: [[55, 60, 64, 67], [55, 59, 62, 67], [57, 60, 64, 69], [53, 57, 60, 65], [53, 57, 62, 65]],
      roots: [48, 43, 45, 41, 38],
    },
    sections: [
      { name: 'Intro',  bars: 4, prog: ['C', 'G', 'Am', 'F'], mel: 'rest',  chord: 'hold', drum: 'simple' },
      { name: 'Verse',  bars: 8, prog: ['C', 'G', 'Am', 'F'], mel: 'steps', chord: 'hold', drum: 'simple' },
      { name: 'Chorus', bars: 8, prog: ['F', 'G', 'C', 'Am', 'F', 'G', 'C', 'C'], mel: 'call', chord: 'push', drum: 'march' },
      { name: 'Outro',  bars: 4, prog: ['F', 'G', 'C', 'C'], mel: 'fade', chord: 'hold', drum: 'simple' },
    ],
  },
];

// Rhythms for automatic harmony lines: beats within a bar
const AUTO_RHYTHMS = {
  sparse:  [0],
  half:    [0, 2],
  push:    [0, 1.5, 2],
  quarter: [0, 1, 2, 3],
};

/** A chord by name: a glove chord (lane 0-4) or a backing-only chord (lane -1). */
function chordInfo(song, name) {
  const i = song.chord.labels.indexOf(name);
  if (i >= 0) return { lane: i, voicing: song.chord.voicings[i], root: song.chord.roots[i] };
  const extra = song.backingChords && song.backingChords[name];
  if (extra) return { lane: -1, voicing: extra.voicing, root: extra.root };
  throw new Error(`${song.title}: unknown chord ${name}`);
}

/** Melody fingers whose note belongs to the chord. */
function chordToneLanes(song, info) {
  const pcs = new Set(info.voicing.map((m) => m % 12).concat([info.root % 12]));
  return song.melody.midi.map((m, lane) => (pcs.has(m % 12) ? lane : -1)).filter((l) => l >= 0);
}

/** Section feel decides what the backing band adds. Older songs fall back on their drum pattern. */
function feelOf(sec) {
  if (sec.feel) return sec.feel;
  if (sec.drum === 'drive') return 'chorus';
  if (sec.drum === 'heartbeat' || sec.drum === 'none') return 'intro';
  return 'verse';
}

/**
 * Turn a song into timed notes (seconds from the first beat).
 * Returns { notes: {melody, chord, rhythm}, backing, duration, beat, sections }.
 */
function buildChart(song) {
  if (song.custom) return buildCustomChart(song);
  const beat = 60 / song.bpm;
  const barLen = 4 * beat;
  const notes = { melody: [], chord: [], rhythm: [] };
  const backing = [];
  const sections = [];
  const arena = song.style === 'arena';
  let bar = 0;
  let wave = 0;

  for (const sec of song.sections) {
    sections.push({ name: sec.name, t: bar * barLen });
    const feel = feelOf(sec);
    const chordPattern = CHORD_PATTERNS[sec.chord] || CHORD_PATTERNS.hold;
    const drum = DRUM_PATTERNS[sec.drum] || DRUM_PATTERNS.none;
    const autoMel = typeof sec.mel === 'string' && sec.mel.startsWith('auto');
    const melPattern = autoMel ? [] : (MELODY_PATTERNS[sec.mel] || []);

    // Written melody: a phrase (4 bars, or 8 if its beats go past 16) that repeats through the section
    const lastBeat = melPattern.reduce((m, x) => Math.max(m, x[0]), -1);
    const phraseBars = Math.max(4, Math.ceil((lastBeat + 1) / 16) * 4);
    for (let phraseStart = 0; phraseStart < sec.bars; phraseStart += phraseBars) {
      for (const [b, finger] of melPattern) {
        const absBar = phraseStart + Math.floor(b / 4);
        if (absBar >= sec.bars) continue;
        notes.melody.push({ t: (bar + phraseStart) * barLen + b * beat, lane: finger });
      }
    }

    for (let i = 0; i < sec.bars; i++) {
      const barStart = (bar + i) * barLen;
      const info = chordInfo(song, sec.prog[i % sec.prog.length]);

      if (info.lane >= 0) for (const b of chordPattern) notes.chord.push({ t: barStart + b * beat, lane: info.lane });

      // Automatic harmony: chord tones that rise and fall in a gentle wave
      if (autoMel) {
        let lanes = chordToneLanes(song, info);
        let prev = notes.melody.length ? notes.melody[notes.melody.length - 1].lane : -1;
        const rhythm = AUTO_RHYTHMS[sec.mel.split(':')[1]] || AUTO_RHYTHMS.half;
        for (const b of rhythm) {
          if (!lanes.length) break;
          const target = 2 + 2 * Math.sin(wave);
          wave += 0.9;
          const pool = lanes.length > 1 ? lanes.filter((l) => l !== prev) : lanes;
          const lane = pool.reduce((best, l) => (Math.abs(l - target) < Math.abs(best - target) ? l : best), pool[0]);
          notes.melody.push({ t: barStart + b * beat, lane });
          prev = lane;
        }
      }

      const isLast = i === sec.bars - 1;
      const groove = isLast && drum.fill ? drum.fill : drum.bar;
      for (const [b, finger] of groove) notes.rhythm.push({ t: barStart + b * beat, lane: finger });
      if (i === 0 && drum.crash) notes.rhythm.push({ t: barStart, lane: 4 });

      // ---- Backing band
      const padType = arena && feel !== 'verse' && feel !== 'build' ? 'choir' : 'pad';
      backing.push({ type: padType, t: barStart, dur: barLen, voicing: info.voicing });
      if (arena && feel === 'chorus') {
        for (let e = 0; e < 8; e++) backing.push({ type: 'bass', t: barStart + e * beat / 2, dur: beat * 0.42, midi: info.root });
      } else if (arena && (feel === 'intro' || feel === 'break' || feel === 'outro')) {
        backing.push({ type: 'bass', t: barStart, dur: barLen * 0.95, midi: info.root });
      } else {
        backing.push({ type: 'bass', t: barStart, dur: beat * 1.8, midi: info.root });
        backing.push({ type: 'bass', t: barStart + 2 * beat, dur: beat * 1.8, midi: info.root });
      }
      if (feel === 'chorus' || feel === 'verse' || feel === 'build') {
        for (let h = 0; h < 8; h++) backing.push({ type: 'hat', t: barStart + h * beat / 2, vel: h % 2 ? 0.25 : 0.4 });
      }
      if (arena && feel === 'chorus' && i === 0) backing.push({ type: 'impact', t: barStart });
      if (arena && feel === 'build') {
        if (i === 0) backing.push({ type: 'riser', t: barStart, dur: sec.bars * barLen });
        if (isLast) for (let r = 0; r < 16; r++) backing.push({ type: 'roll', t: barStart + r * beat / 4, vel: 0.25 + 0.5 * r / 15 });
      }
    }
    bar += sec.bars;
  }

  for (const part of Object.keys(notes)) {
    notes[part].sort((a, b) => a.t - b.t || a.lane - b.lane);
    notes[part] = notes[part].filter((n, i, arr) => i === 0 || !(arr[i - 1].t === n.t && arr[i - 1].lane === n.lane));
  }
  backing.sort((a, b) => a.t - b.t);
  return { notes, backing, duration: bar * barLen, beat, barLen, sections };
}

/** A recorded chart played over the player's own audio file. */
function buildCustomChart(song) {
  const c = song.chart;
  const notes = { melody: [], chord: [], rhythm: [] };
  for (const p of Object.keys(notes)) notes[p] = (c.notes[p] || []).map((n) => ({ t: n.t, lane: n.lane })).sort((a, b) => a.t - b.t);
  const beat = 60 / (c.bpm || 120);
  return {
    notes,
    backing: [{ type: 'music', t: 0 }],
    duration: song.audioDuration || Math.max(1, ...Object.values(notes).flat().map((n) => n.t + 1)),
    beat, barLen: beat * 4,
    offset: c.offset || 0,
    sections: (c.sections && c.sections.length ? c.sections : [{ name: c.title || 'Your song', t: 0 }])
      .map((x) => ({ name: x.name, t: x.t })),
    lyrics: (c.lyrics || []).filter((l) => l.t != null).sort((a, b) => a.t - b.t),
  };
}

function noteLabel(song, part, lane) {
  if (part === 'melody') return song.melody.labels[lane];
  if (part === 'chord') return song.chord.labels[lane];
  return DRUM_LABELS[lane];
}

function songLengthText(song) {
  const bars = song.sections.reduce((s, x) => s + x.bars, 0);
  const secs = Math.round(bars * 4 * 60 / song.bpm);
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
}
