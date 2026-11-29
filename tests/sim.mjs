// Reproducible playtests of server.js: node tests/sim.mjs
// Runs server.js with its own bot() in every seat, mixed seats, slow/variable tick intervals and same-room replay.
import fs from 'node:fs'
import path from 'node:path'
import url from 'node:url'
const here = path.dirname(url.fileURLToPath(import.meta.url))
const src = fs.readFileSync(path.join(here, '..', 'server.js'), 'utf8').replace("'@palcade/sdk/algorithms'", "'./algorithms.js'")
fs.writeFileSync(path.join(here, '.server.build.mjs'), src)
const game = (await import(path.join(here, '.server.build.mjs') + '?' + Date.now())).default

function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }

function run({ seed, seats, tickMs = 50, jitter = 0, maxMs = 15 * 60 * 1000, humanScript = null, replay = false, label }) {
  const events = { pop: 0, relay: 0, hurt: 0, down: 0, wave: [], result: [], slam: 0, just: 0, fever: 0 }
  let ended = 0
  let pub = null
  const r = rng(seed)
  const ctx = { now: 1000, roomStart: null, random: r, broadcast(d) {
      if (d.t === 'pop') events.pop += d.e.length
      if (d.t === 'relay') events.relay++
      if (d.t === 'hurt') events.hurt++
      if (d.t === 'down') events.down++
      if (d.t === 'wave') events.wave.push(d.w)
      if (d.t === 'result') events.result.push(d.win)
      if (d.t === 'slam') { events.slam++; if (d.j) events.just++ }
      if (d.t === 'fever') events.fever++
    }, send() {}, setPublic(v) { pub = v }, setPublicFor() {}, kick() {}, end() { ended++ }, setVoice() {} }
  const state = game.init(ctx)
  for (const p of seats) game.join(state, p, ctx)
  const errors = []
  let rounds = 0
  const startT = ctx.now
  let lastPhase = null
  while (ctx.now - startT < maxMs) {
    const dt = tickMs + (jitter ? Math.floor(r() * jitter) : 0)
    ctx.now += dt
    for (const p of seats) {
      try {
        if (p.kind === 'human') {
          const msg = humanScript && humanScript(state, p, ctx)
          if (msg) game.message(state, p, msg, ctx)
        } else {
          const a = game.bot(state, p, ctx)
          if (a !== undefined) {
            if (!a || typeof a.type !== 'string' || !(a.type in game.actions || a.type === 'move')) errors.push('bad action ' + JSON.stringify(a))
            game.message(state, p, a, ctx)
          }
        }
      } catch (e) { errors.push(String(e.stack || e)); break }
    }
    try { game.tick(state, dt / 1000, ctx) } catch (e) { errors.push(String(e.stack || e)); break }
    // view must be JSON and small
    if (Math.floor(ctx.now / 1000) !== Math.floor((ctx.now - dt) / 1000)) {
      for (const p of seats) {
        const v = JSON.stringify(game.view(state, p))
        if (v.length > 16000) errors.push('view too big ' + v.length)
      }
      const ps = JSON.stringify(pub)
      if (ps.length > 200000) errors.push('public too big')
    }
    if (state.phase === 'result' && lastPhase !== 'result') {
      rounds++
      if (replay && rounds < 2) { for (const p of seats) if (p.kind === 'human') game.message(state, p, { type: 'again' }, ctx) }
      else break
    }
    lastPhase = state.phase
  }
  const res = state.result
  const ok = errors.length === 0 && state.phase === 'result' && ended >= 1 && (!replay || rounds >= 2)
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label} seed=${seed} tick=${tickMs}${jitter ? '+' + jitter : ''} -> ${res ? (res.win ? 'WIN' : 'LOSE') : state.phase} wave=${res && res.wave} score=${res && res.score} maxChain=${res && res.maxChain} full=${res && res.full} just%=${res && res.just} pops=${events.pop} relays=${events.relay} slams=${events.slam} hurts=${events.hurt} downs=${events.down} fevers=${events.fever} rounds=${rounds} time=${Math.round((ctx.now - startT) / 1000)}s`)
  if (errors.length) console.log(errors.slice(0, 5).join('\n'))
  return ok
}

const bot = (i) => ({ id: 'bot:' + i, name: 'Bot ' + i, color: '#e66', kind: 'bot' })
const pal = (i) => ({ id: 'pal:' + i, name: 'Pal ' + i, color: '#6e6', kind: 'pal' })
const human = (i) => ({ id: 'h:' + i, name: 'H' + i, color: '#66e', kind: 'human' })
// a scripted person: ready, stands still near centre and slams on every 3rd beat, picks the first card
function idleHuman(state, p, ctx) {
  if (state.phase === 'lobby' && !state.seats[p.id].ready) return { type: 'ready', v: true }
  if (state.phase === 'pick' && state.picks && state.picks[p.id] && state.picks[p.id].c < 0) return { type: 'pick', i: 0 }
  if (state.phase === 'play') {
    const k = Math.floor((ctx.now - state.t0) / 500)
    if (k >= 0 && k % 3 === 0 && (ctx.now - state.t0) % 500 < 60) return { type: 'slam', c: 1, j: true }
    if (k >= -1 && (k + 1) % 3 === 0 && (ctx.now - state.t0 - k * 500) > 50 && state.pl[p.id].chargeAt === null) return { type: 'charge' }
    return { type: 'pos', x: 480, y: 320, f: 0 }
  }
  return null
}

let all = true
for (const seed of [1, 2, 3]) all = run({ seed, seats: [bot(1), bot(2), bot(3), bot(4)], label: '4 bots' }) && all
all = run({ seed: 7, seats: [bot(1)], label: '1 bot solo' }) && all
all = run({ seed: 8, seats: [pal(1), bot(2)], label: 'pal+bot' }) && all
all = run({ seed: 9, seats: [human(1), bot(2), bot(3)], humanScript: idleHuman, label: 'human+2 bots' }) && all
all = run({ seed: 10, seats: [bot(1), bot(2)], tickMs: 60, jitter: 40, label: 'slow variable ticks' }) && all
all = run({ seed: 11, seats: [human(1), bot(2)], humanScript: idleHuman, replay: true, label: 'replay in same room' }) && all
console.log(all ? 'ALL PASS' : 'SOME FAILED')
process.exitCode = all ? 0 : 1

// Exercise trusted human timing against the server's independent hold duration.
function rhythmRegression() {
  const events = []
  const ctx = {
    now: 1000, random: rng(21), broadcast(d) { events.push(d) },
    setPublic() {}, end() {},
  }
  const state = game.init(ctx)
  const a = human(1), b = human(2)
  game.join(state, a, ctx)
  game.join(state, b, ctx)
  game.message(state, a, { type: 'start' }, ctx)
  // Isolate one beat and an enemy just in each player's reach.
  state.spawnBeat = 100
  const add = (id, player) => {
    const { x, y } = state.pl[player.id]
    state.en[id] = [x, y, 100]
    state.ex[id] = { type: 'boss', hp: 100, x, y, px: x, py: y, hop: 0 }
    state.boss = id
  }
  add('B1', a)
  ctx.now = state.t0 - 50
  game.message(state, a, { type: 'charge' }, ctx)
  ctx.now = state.t0
  game.message(state, a, { type: 'slam', c: 1, j: true }, ctx)
  if (state.justN || events.some((d) => d.t === 'relay')) throw new Error('Short tap got JUST or RELAY')
  ctx.now = state.t0 + 250
  game.message(state, b, { type: 'charge' }, ctx)
  game.message(state, a, { type: 'charge' }, ctx)
  ctx.now = state.t0 + 1000
  game.message(state, b, { type: 'slam', c: 0.8, j: true }, ctx)
  game.message(state, a, { type: 'slam', c: 0.8, j: true }, ctx)
  if (state.justN !== 2 || !events.some((d) => d.t === 'bhit' && d.n === 8)) {
    throw new Error('Charged human hits did not relay for bonus boss damage')
  }
  console.log('PASS short inputs and charged two-player boss relay')
}
rhythmRegression()

// A graze can reach one neighbour, then the propagation budget is spent.
function propagationRegression() {
  const ctx = { now: 1000, random: rng(22), broadcast() {}, setPublic() {}, end() {} }
  const player = human(1)
  const state = game.init(ctx)
  game.join(state, player, ctx)
  game.message(state, player, { type: 'start' }, ctx)
  state.spawnBeat = 100
  const p = state.pl[player.id]
  for (let i = 0; i < 5; i++) {
    const id = 'l' + i
    const x = p.x + 45 + 41 * i, y = p.y
    state.en[id] = [x, y]
    state.ex[id] = { type: 'lantern', hp: 1, x, y, px: x, py: y, hop: 0, frozen: state.t0 + 1000 }
  }
  ctx.now = state.t0
  game.message(state, player, { type: 'charge' }, ctx)
  ctx.now += 100
  game.message(state, player, { type: 'slam', c: 0.2, j: false }, ctx)
  for (let i = 0; i < 6; i++) {
    ctx.now += 125
    game.tick(state, 0.125, ctx)
  }
  if (Object.keys(state.en).join(',') !== 'l2,l3,l4') throw new Error('A light graze cleared beyond one neighbour')
  console.log('PASS chain propagation limit on a light graze')
}
propagationRegression()
