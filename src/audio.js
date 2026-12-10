// Small synthesized sound set (no audio files). Started from a click.
let ctx = null, master = null, noiseBuf = null;

export function initAudio() {
  if (ctx) return;
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  } catch { ctx = null; }
}

function noise(dur, freq, q, vol, type = 'lowpass') {
  if (!ctx) return;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource(); src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t, Math.random() * 0.5, dur + 0.05);
}
function tone(freq, dur, vol, type = 'sine', to = null) {
  if (!ctx) return;
  const t = ctx.currentTime;
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}

const SHOT = {
  ar: [0.12, 1600, 0.5], smg: [0.08, 2200, 0.4], pi: [0.1, 1900, 0.45], sg: [0.3, 900, 0.8],
  sn: [0.45, 1200, 0.9], rl: [0.5, 500, 0.7], mg: [0.07, 1300, 0.42],
};
export const sfx = {
  shot(kind, dist = 0) {
    const s = SHOT[kind] || SHOT.ar;
    const v = Math.max(0, 1 - dist / 260) * s[2];
    if (v < 0.02) return;
    noise(s[0], s[1] * (dist > 40 ? 0.5 : 1), 0.7, v);
    if (dist < 40) tone(kind === 'sg' ? 90 : 140, 0.08, v * 0.5, 'square', 50);
  },
  hit(head) { tone(head ? 1400 : 950, 0.06, 0.25, 'triangle'); },
  shieldHit() { tone(700, 0.08, 0.2, 'sine', 1100); },
  pickaxe() { noise(0.09, 700, 2, 0.4, 'bandpass'); tone(180, 0.07, 0.25, 'triangle', 90); },
  build() { tone(520, 0.05, 0.12, 'square', 760); },
  pickup() { tone(660, 0.06, 0.15, 'sine', 990); },
  boom(dist = 0) { const v = Math.max(0.05, 1 - dist / 300); noise(0.9, 400, 0.5, v); tone(60, 0.6, v * 0.6, 'sine', 30); },
  spin() { tone(90, 0.5, 0.12, 'sawtooth', 420); },
  reload() { tone(300, 0.05, 0.12, 'square'); setTimeout(() => tone(420, 0.05, 0.12, 'square'), 120); },
  shieldBreak() { tone(1800, 0.18, 0.18, 'triangle', 600); noise(0.15, 3000, 1, 0.12, 'highpass'); },
  heal() { tone(440, 0.25, 0.12, 'sine', 880); },
  elim() { tone(523, 0.12, 0.2, 'triangle'); setTimeout(() => tone(784, 0.2, 0.2, 'triangle'), 110); },
  storm() { noise(0.4, 300, 1, 0.15, 'bandpass'); },
  chest() { tone(880, 0.3, 0.12, 'sine', 1320); tone(1320, 0.3, 0.08, 'sine', 1760); },
  warn() { tone(330, 0.4, 0.2, 'sawtooth', 220); },
  crash(k = 1) { noise(0.35, 700, 0.8, 0.12 + 0.3 * k); tone(120, 0.25, 0.12 * k, 'square', 60); },
  // A steady engine hum for the vehicle you're in; null fades it out.
  engine(e) {
    if (!ctx) return;
    if (!engine) {
      if (!e) return;
      const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      o1.type = 'sawtooth'; o2.type = 'square'; f.type = 'lowpass'; f.frequency.value = 600; g.gain.value = 0;
      o1.connect(f); o2.connect(f); f.connect(g); g.connect(master); o1.start(); o2.start();
      engine = { o1, o2, f, g };
    }
    const t = ctx.currentTime;
    if (!e) { engine.g.gain.setTargetAtTime(0, t, 0.12); return; }
    const base = e.boat ? 62 : 48, hz = base + e.k * (e.boat ? 120 : 140) + e.gas * 10;
    engine.o1.frequency.setTargetAtTime(hz, t, 0.08);
    engine.o2.frequency.setTargetAtTime(hz * 0.5, t, 0.08);
    engine.f.frequency.setTargetAtTime(380 + e.k * 900 + e.gas * 300, t, 0.1);
    engine.g.gain.setTargetAtTime(0.035 + e.gas * 0.03 + e.k * 0.02, t, 0.1);
  },
};
let engine = null;
