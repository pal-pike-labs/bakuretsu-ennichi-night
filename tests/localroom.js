// Test-only room for the local preview harness, which cannot run server.js.
// Runs the same rules (tests/.server.build.mjs, written by `node tests/sim.mjs` from server.js) in the page.
// Palcade itself always runs server.js; the game only loads this file when the harness refuses the room.
export async function createLocalRoom(me) {
  const game = (await import('./.server.build.mjs?' + Date.now())).default
  let seed = 12345
  const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }
  const listeners = { state: [], message: [] }
  const emit = (ev, ...a) => { for (const f of listeners[ev] || []) f(...a) }
  let pub = null
  const outbox = []
  const ctx = {
    now: Date.now(), roomStart: null, random,
    broadcast(d) { outbox.push(d) }, send(id, d) { if (id === me.id) outbox.push(d) },
    setPublic(v) { pub = v }, setPublicFor() {}, kick() {}, end() { room.ended = true }, setVoice() {},
  }
  const state = game.init(ctx)
  const players = [{ ...me, kind: 'human' }]
  let botN = 0
  const flush = () => {
    const msgs = outbox.splice(0)
    for (const m of msgs) emit('message', m, 'server')
    if (pub) { room.state = JSON.parse(JSON.stringify(pub)); room.stateAt = ctx.now; emit('state', room.state) }
  }
  const room = {
    id: 'local', me: players[0], players, state: null, stateAt: null,
    send(data) { ctx.now = Date.now(); try { game.message(state, players[0], data, ctx) } catch (e) { console.error(e) } },
    sendTo() {}, on(ev, f) { (listeners[ev] ||= []).push(f); return () => {} },
    serverNow() { return Date.now() }, end() {}, async leave() { clearInterval(timer) },
    debug: { get state() { return state } },
  }
  game.join(state, players[0], ctx)
  const dt = 1000 / (game.tickRate || 20)
  const timer = setInterval(() => {
    ctx.now = Date.now()
    for (const p of players) if (p.kind !== 'human') {
      try { const a = game.bot(state, p, ctx); if (a !== undefined) game.message(state, p, a, ctx) } catch (e) { console.error(e) }
    }
    try { game.tick(state, dt / 1000, ctx) } catch (e) { console.error(e) }
    flush()
  }, dt)
  flush()
  return {
    room,
    addBot() {
      if (players.length >= 4) throw new Error('full')
      const b = { id: 'bot:' + (++botN), name: 'AI ' + botN, color: '#e66', kind: 'bot' }
      players.push(b); ctx.now = Date.now(); game.join(state, b, ctx); flush(); return b
    },
    removeBot(id) {
      const i = players.findIndex((p) => p.id === id)
      if (i > 0) { const [b] = players.splice(i, 1); game.leave(state, b, ctx); flush() }
    },
  }
}
