// Web Audio mixer, sampled effects and a synthesized 120 BPM festival band
// locked to the room's song clock so every beat the player hears is a beat the game judges.
export const BPM = 120
export const BEAT = 60000 / BPM
export const STEP = BEAT / 4

const AC = window.AudioContext || window.webkitAudioContext
export const ac = new AC()
const master = ac.createGain(); master.gain.value = 0.55
const comp = ac.createDynamicsCompressor()
comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.15
master.connect(comp).connect(ac.destination)
const musicBus = ac.createGain(); musicBus.gain.value = 0.42; musicBus.connect(master)
const sfxBus = ac.createGain(); sfxBus.gain.value = 0.95; sfxBus.connect(master)
const echo = ac.createDelay(1); echo.delayTime.value = BEAT * 0.75 / 1000
const echoGain = ac.createGain(); echoGain.gain.value = 0.22
echo.connect(echoGain).connect(echo); echoGain.connect(musicBus)

let muted = false
export function setMuted(m) { muted = m; master.gain.setTargetAtTime(m ? 0 : 0.55, ac.currentTime, 0.03) }
export function isMuted() { return muted }
export function unlock() { if (ac.state !== 'running') ac.resume() }

const buffers = {}
export async function loadSamples(list, onEach) {
  await Promise.all(Object.entries(list).map(async ([name, url]) => {
    const data = await (await fetch(url)).arrayBuffer()
    buffers[name] = await ac.decodeAudioData(data)
    onEach && onEach()
  }))
}

export function sample(name, { vol = 1, rate = 1, at = 0, jitter = 0.06 } = {}) {
  const b = buffers[name]
  if (!b) return
  const s = ac.createBufferSource()
  s.buffer = b
  s.playbackRate.value = rate * (1 - jitter / 2 + Math.random() * jitter)
  const g = ac.createGain(); g.gain.value = vol
  s.connect(g).connect(sfxBus)
  s.start(Math.max(ac.currentTime, at))
}

// ---------- synth voices ----------
const noiseBuf = (() => {
  const b = ac.createBuffer(1, ac.sampleRate, ac.sampleRate)
  const d = b.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  return b
})()
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12)

function env(g, t, a, peak, dec, sus = 0.0001) {
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(peak, t + a)
  g.gain.exponentialRampToValueAtTime(sus, t + a + dec)
}

function kick(t, v = 1, bus = musicBus) {
  const o = ac.createOscillator(), g = ac.createGain()
  o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12)
  env(g, t, 0.002, 0.9 * v, 0.28)
  o.connect(g).connect(bus); o.start(t); o.stop(t + 0.32)
}
function noise(t, { v = 0.3, dur = 0.05, type = 'highpass', f = 7000, q = 0.7, bus = musicBus } = {}) {
  const s = ac.createBufferSource(); s.buffer = noiseBuf
  const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q
  const g = ac.createGain(); env(g, t, 0.001, v, dur)
  s.connect(fl).connect(g).connect(bus); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05)
}
function clap(t, v = 0.35) {
  for (let i = 0; i < 3; i++) noise(t + i * 0.011, { v: v * (i === 2 ? 1 : 0.6), dur: i === 2 ? 0.12 : 0.02, type: 'bandpass', f: 1500, q: 1.2 })
}
function taiko(t, v = 0.7, m = 45) {
  const o = ac.createOscillator(), g = ac.createGain()
  o.frequency.setValueAtTime(mtof(m) * 1.6, t); o.frequency.exponentialRampToValueAtTime(mtof(m), t + 0.06)
  env(g, t, 0.003, v, 0.45)
  o.connect(g).connect(musicBus); o.start(t); o.stop(t + 0.5)
  noise(t, { v: v * 0.25, dur: 0.06, type: 'lowpass', f: 900 })
}
function bass(t, m, dur, v = 0.28) {
  const o = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain()
  o.type = 'sawtooth'; o.frequency.value = mtof(m)
  f.type = 'lowpass'; f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(220, t + dur); f.Q.value = 6
  env(g, t, 0.005, v, dur)
  o.connect(f).connect(g).connect(musicBus); o.start(t); o.stop(t + dur + 0.05)
}
function pluck(t, m, v = 0.25, bus = musicBus, dec = 0.5) {
  const o = ac.createOscillator(), o2 = ac.createOscillator(), g = ac.createGain(), f = ac.createBiquadFilter()
  o.type = 'triangle'; o.frequency.value = mtof(m)
  o2.type = 'square'; o2.frequency.value = mtof(m) * 2.002
  const g2 = ac.createGain(); g2.gain.value = 0.18
  f.type = 'lowpass'; f.frequency.setValueAtTime(5200, t); f.frequency.exponentialRampToValueAtTime(900, t + dec)
  env(g, t, 0.002, v, dec)
  o.connect(f); o2.connect(g2).connect(f); f.connect(g).connect(bus)
  o.start(t); o2.start(t); o.stop(t + dec + 0.05); o2.stop(t + dec + 0.05)
  return g
}
function flute(t, m, dur, v = 0.16) {
  const o = ac.createOscillator(), g = ac.createGain(), lfo = ac.createOscillator(), lg = ac.createGain()
  o.type = 'sine'; o.frequency.value = mtof(m)
  lfo.frequency.value = 5.5; lg.gain.value = mtof(m) * 0.012
  lfo.connect(lg).connect(o.frequency)
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.04)
  g.gain.setValueAtTime(v, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  o.connect(g).connect(musicBus); g.connect(echo)
  o.start(t); lfo.start(t); o.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05)
  noise(t, { v: v * 0.25, dur: 0.06, type: 'bandpass', f: mtof(m) * 2, q: 3 })
}
function bell(t, m, v = 0.18, bus = sfxBus) {
  const c = ac.createOscillator(), mo = ac.createOscillator(), mg = ac.createGain(), g = ac.createGain()
  c.frequency.value = mtof(m); mo.frequency.value = mtof(m) * 3.5; mg.gain.value = mtof(m) * 2
  mo.connect(mg).connect(c.frequency)
  env(g, t, 0.002, v, 0.9)
  c.connect(g).connect(bus); g.connect(echo)
  c.start(t); mo.start(t); c.stop(t + 1); mo.stop(t + 1)
}
function pad(t, ms, dur, v = 0.05) {
  for (const m of ms) {
    const o = ac.createOscillator(), g = ac.createGain(), f = ac.createBiquadFilter()
    o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = (Math.random() - 0.5) * 14
    f.type = 'lowpass'; f.frequency.value = 1100
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.5)
    g.gain.setValueAtTime(v, t + dur - 0.4); g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    o.connect(f).connect(g).connect(musicBus); o.start(t); o.stop(t + dur + 0.05)
  }
}

// D minor pentatonic
const SCALE = [62, 65, 67, 69, 72, 74, 77, 79, 81, 84, 86]
const CHORDS = [[50, 57, 62, 65], [46, 53, 58, 62], [48, 55, 60, 64], [45, 52, 57, 61]] // Dm Bb C A
const BASSLINE = [38, 34, 36, 33]
const LEAD = [ // 4 bars of 16 steps: midi or 0, held notes by length array
  [[0, 74, 2], [2, 72, 2], [4, 69, 4], [8, 72, 2], [10, 74, 2], [12, 77, 4]],
  [[0, 74, 4], [4, 72, 2], [6, 70, 2], [8, 69, 6], [14, 67, 2]],
  [[0, 72, 2], [2, 74, 2], [4, 77, 2], [6, 79, 2], [8, 81, 4], [12, 79, 2], [14, 77, 2]],
  [[0, 76, 4], [4, 74, 2], [6, 72, 2], [8, 73, 8]],
]
const ARP = [0, 2, 1, 3, 2, 1, 3, 2]

// ---------- sequencer ----------
// mode: 'off' | 'title' | 'play'; layers driven by game intensity
const seq = { mode: 'off', t0: 0, off: 0, next: 0, intensity: 0, fever: false, boss: false, calm: false }
export function setMusic(mode, t0) {
  if (mode !== seq.mode || (t0 !== undefined && t0 !== seq.t0)) {
    seq.mode = mode
    if (t0 !== undefined) seq.t0 = t0
    seq.next = -1
  }
}
export function setIntensity({ intensity, fever, boss, calm }) {
  if (intensity !== undefined) seq.intensity = intensity
  if (fever !== undefined) seq.fever = fever
  if (boss !== undefined) seq.boss = boss
  if (calm !== undefined) seq.calm = calm
}

// map between the song clock (server ms) and the audio clock
const clock = { off: null }
export function syncClock(serverNow) {
  const sample = serverNow - ac.currentTime * 1000
  if (clock.off === null || Math.abs(sample - clock.off) > 160) clock.off = sample
  else clock.off += (sample - clock.off) * 0.03
}
export function outLatency() { return ((ac.outputLatency || 0) + (ac.baseLatency || 0)) * 1000 }
/** the song-clock time the player is hearing right now */
export function heardNow() { return ac.currentTime * 1000 + (clock.off || 0) - outLatency() }
export function audioAt(songMs) { return (songMs - (clock.off || 0)) / 1000 }

const titleT0 = { v: 0 }
export function pump() {
  if (ac.state !== 'running' || seq.mode === 'off') return
  let t0 = seq.t0
  let nowSong
  if (seq.mode === 'title') {
    if (!titleT0.v) titleT0.v = ac.currentTime * 1000
    t0 = titleT0.v
    nowSong = ac.currentTime * 1000
  } else {
    if (clock.off === null) return
    nowSong = ac.currentTime * 1000 + clock.off
  }
  const ahead = 140
  let k = Math.floor((nowSong - t0) / STEP)
  if (seq.next < k) seq.next = k
  while (t0 + seq.next * STEP < nowSong + ahead) {
    const step = seq.next
    const at = seq.mode === 'title' ? (t0 + step * STEP) / 1000 : audioAt(t0 + step * STEP)
    if (at >= ac.currentTime - 0.01 && step >= 0) playStep(step, at)
    seq.next++
  }
}

function playStep(step, t) {
  const s16 = ((step % 16) + 16) % 16
  const bar = Math.floor(step / 16)
  const chordI = ((bar % 4) + 4) % 4
  if (seq.mode === 'title') {
    if (s16 % 2 === 0) {
      const ch = CHORDS[chordI]
      const n = ch[(s16 / 2) % 4] + 12
      pluck(t, n, 0.12, musicBus, 0.7)
    }
    if (s16 === 0) { pad(t, CHORDS[chordI].map((m) => m + 12), BEAT * 4 / 1000, 0.035); if (bar % 2 === 0) taiko(t, 0.35, 43) }
    if (s16 === 8 && bar % 2 === 1) taiko(t, 0.25, 48)
    return
  }
  // play mode
  const I = seq.intensity
  const calm = seq.calm
  if (s16 % 4 === 0) kick(t, calm ? 0.55 : 1)
  if (!calm && s16 % 4 === 2) noise(t, { v: 0.12, dur: 0.04 })
  if (I >= 1 || seq.fever || seq.boss) {
    if (s16 === 4 || s16 === 12) clap(t, 0.3)
    if (s16 % 2 === 1) noise(t, { v: 0.05, dur: 0.02, f: 9000 })
    const bn = BASSLINE[chordI]
    if ([0, 3, 6, 8, 11, 14].includes(s16)) bass(t, bn + (s16 === 6 || s16 === 14 ? 12 : 0), 0.18)
  } else if (s16 === 0) bass(t, BASSLINE[chordI], 0.5, 0.18)
  if (s16 === 0 && !calm) pad(t, CHORDS[chordI], BEAT * 4 / 1000, I >= 1 ? 0.03 : 0.022)
  if (seq.fever || seq.boss || I >= 2) {
    if (s16 % 2 === 0) {
      const ch = CHORDS[chordI]
      pluck(t, ch[ARP[(s16 / 2) % 8] % 4] + 24, 0.07, musicBus, 0.22)
    }
    const phrase = LEAD[((bar % 4) + 4) % 4]
    for (const [st, m, len] of phrase) if (st === s16) flute(t, m, len * STEP / 1000 * 0.95, 0.12)
  }
  if ((seq.fever || seq.boss) && bar % 4 === 3 && s16 >= 8) taiko(t, 0.5, s16 % 4 === 0 ? 43 : 48)
}

// ---------- game sounds ----------
export const sfx = {
  slam(just, charge, at = ac.currentTime, level = 1) {
    sample('slam', { vol: (0.75 + 0.25 * charge) * level, rate: just ? 1 : 1.08, at, jitter: 0 })
    kick(at, 0.8 * level, sfxBus)
    if (just) { bell(at, 86, 0.16 * level); bell(at + 0.06, 93, 0.1 * level) }
  },
  charge() { noise(ac.currentTime, { v: 0.05, dur: 0.25, type: 'bandpass', f: 2400, q: 4, bus: sfxBus }) },
  chainNote(n, at) {
    const m = SCALE[(n - 1) % SCALE.length] + 12 * Math.min(1, Math.floor((n - 1) / SCALE.length))
    pluck(at, Math.min(m, 98), 0.16, sfxBus, 0.35)
    if (n % 5 === 0) bell(at, Math.min(m + 12, 100), 0.08)
  },
  pop(at, big) { sample('pop', { vol: big ? 0.7 : 0.42, rate: big ? 0.85 : 1.1, at }) },
  coin(at) { sample('coin', { vol: 0.28, rate: 1.1, at }) },
  poof() { sample('poof', { vol: 0.3 }) },
  hurt() { sample('hurt', { vol: 0.8 }) },
  relay(n) { const t = ac.currentTime; bell(t, 81, 0.14); bell(t + 0.08, 86, 0.14); bell(t + 0.16, 93 + Math.min(n, 4), 0.12) },
  fever() { const t = ac.currentTime; [74, 77, 81, 86, 89].forEach((m, i) => bell(t + i * 0.06, m, 0.12)); sample('cheer', { vol: 0.55 }) },
  telegraph(at) { const o = ac.createOscillator(), g = ac.createGain(); o.type = 'square'; o.frequency.value = 330; env(g, at, 0.002, 0.06, 0.12); o.connect(g).connect(sfxBus); o.start(at); o.stop(at + 0.15) },
  land() { taiko(ac.currentTime, 0.55, 40); noise(ac.currentTime, { v: 0.25, dur: 0.2, type: 'lowpass', f: 700, bus: sfxBus }) },
  fire() { noise(ac.currentTime, { v: 0.3, dur: 0.35, type: 'bandpass', f: 600, q: 0.8, bus: sfxBus }); kick(ac.currentTime, 0.5, sfxBus) },
  kuji() { sample('kuji', { vol: 0.5, jitter: 0 }) },
  pick() { const t = ac.currentTime; bell(t, 79, 0.12); bell(t + 0.07, 86, 0.1) },
  click() { pluck(ac.currentTime, 79, 0.08, sfxBus, 0.12) },
  wave() { const t = ac.currentTime; taiko(t, 0.6, 43); taiko(t + 0.25, 0.6, 48); taiko(t + 0.5, 0.8, 43) },
  clear() { sample('cheer', { vol: 0.5 }); const t = ac.currentTime; [69, 72, 74, 77, 81].forEach((m, i) => pluck(t + i * 0.09, m + 12, 0.14, sfxBus, 0.5)) },
  bossHit() { noise(ac.currentTime, { v: 0.15, dur: 0.08, type: 'bandpass', f: 1800, q: 2, bus: sfxBus }) },
  bossDown() { const t = ac.currentTime; for (let i = 0; i < 8; i++) sample('pop', { vol: 0.6, rate: 0.7 + i * 0.06, at: t + 0.3 + i * 0.11 }); sample('cheer', { vol: 0.7, at: t + 0.4 }) },
  down() { const t = ac.currentTime; [69, 65, 62].forEach((m, i) => pluck(t + i * 0.12, m, 0.14, sfxBus, 0.4)) },
  revive() { const t = ac.currentTime; [62, 69, 74].forEach((m, i) => pluck(t + i * 0.08, m + 12, 0.14, sfxBus, 0.4)) },
  win() { sample('cheer', { vol: 0.7 }); const t = ac.currentTime; [74, 77, 81, 86].forEach((m, i) => flute(t + i * 0.18, m, 0.5, 0.14)) },
  lose() { const t = ac.currentTime; [69, 67, 65, 62].forEach((m, i) => flute(t + i * 0.3, m, 0.6, 0.12)) },
}
