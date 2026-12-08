'use strict';
// Shared by the big screen (game.js) and the player phones (phone.js).

const PARTS = ['melody', 'chord', 'rhythm'];
const PART_INFO = {
  melody: { name: 'Melody', icon: '♪', color: '#3ee6ff', keys: ['q', 'w', 'e', 'r', 't'] },
  chord:  { name: 'Chords', icon: '♫', color: '#ff4f8b', keys: ['a', 's', 'd', 'f', 'g'] },
  rhythm: { name: 'Drums',  icon: '◉', color: '#ffd24a', keys: ['z', 'x', 'c', 'v', 'b'] },
};
const FINGER_NAMES = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'];
const LANE_COLORS = ['#ff5f6d', '#ffa94d', '#ffe066', '#69db7c', '#4dabf7'];
const JUDGES = [
  { name: 'PERFECT', win: 0.045, score: 300, acc: 1.0,  color: '#ffd24a' },
  { name: 'GREAT',   win: 0.090, score: 200, acc: 0.75, color: '#4dff9a' },
  { name: 'GOOD',    win: 0.140, score: 100, acc: 0.4,  color: '#3ee6ff' },
];
const MISS_COLOR = '#ff5f6d';
const GOOD_WIN = JUDGES[2].win;
const STARS = { S: 5, A: 4, B: 3, C: 2, D: 1 };
const RANK_TITLES = { S: 'LEGENDARY!', A: 'AMAZING!', B: 'GREAT SHOW!', C: 'NICE TRY!', D: 'KEEP PRACTICING!' };

function rankFor(acc) {
  if (acc >= 0.95) return 'S';
  if (acc >= 0.85) return 'A';
  if (acc >= 0.70) return 'B';
  if (acc >= 0.55) return 'C';
  return 'D';
}

function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${Math.max(0, Math.min(1, a))})`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/**
 * Keeps this page's clock in step with the server's, so every phone and the big screen
 * can start a song at the same moment. Uses the fastest of the recent ping round trips.
 */
class ClockSync {
  constructor() { this.samples = []; this.offset = null; this.rtt = null; this.timers = []; }

  start(ws) {
    this.stop();
    this.ws = ws;
    let n = 0;
    const burst = setInterval(() => { this.ping(); if (++n >= 8) clearInterval(burst); }, 120);
    this.timers = [burst, setInterval(() => this.ping(), 2500)];
    this.ping();
  }

  stop() { for (const t of this.timers) clearInterval(t); this.timers = []; }

  ping() {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify({ type: 'ping', t: performance.now() }));
  }

  onPong(m) {
    if (typeof m.server !== 'number' || typeof m.t !== 'number') return;
    const now = performance.now();
    const rtt = now - m.t;
    if (rtt < 0 || rtt > 3000) return;
    this.samples.push({ rtt, off: m.server * 1000 - (m.t + rtt / 2) });
    if (this.samples.length > 12) this.samples.shift();
    const best = this.samples.reduce((a, b) => (b.rtt < a.rtt ? b : a));
    this.offset = best.off;
    this.rtt = best.rtt;
  }

  get ready() { return this.offset != null; }

  /** Server time in seconds. */
  serverNow() { return (performance.now() + (this.offset || 0)) / 1000; }
}
