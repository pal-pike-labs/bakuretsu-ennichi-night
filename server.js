// バクレツ縁日ナイト — server-authoritative co-op rhythm brawler
import { objectSchema } from '@palcade/sdk/algorithms'

const RULES = 4
const BEAT = 500            // 120 BPM
const STEP = BEAT / 4       // 16th note
const ARENA = { w: 760, h: 500 }
const MAX_SEATS = 4
const SPEED = 150           // px/s
const PLAYER_R = 10
const CHARGE_FULL = 500     // ms for a full charge
const JUST_CHARGE = 320
const CHAIN_GAP = BEAT * 4
const FEVER_MS = BEAT * 32  // 8 bars
const WAVES = [
  { lantern: 40, kasa: 0, group: 5, every: 2, teach: true },
  { lantern: 58, kasa: 3, group: 6, every: 2 },
  { lantern: 72, kasa: 6, group: 7, every: 2 },
  { lantern: 88, kasa: 7, group: 8, every: 2 },
  { boss: true },
]
const MAX_ALIVE = 56
const COLORS = ['red', 'blue', 'gold', 'green']
const SKILLS = {
  r_big:   { c: 'red', max: 3 },
  r_slam:  { c: 'red', max: 3 },
  r_star:  { c: 'red', max: 3 },
  b_ice:   { c: 'blue', max: 3 },
  b_yoyo:  { c: 'blue', max: 3 },
  b_bell:  { c: 'blue', max: 2 },
  g_cat:   { c: 'gold', max: 3 },
  g_rake:  { c: 'gold', max: 3 },
  g_mallet:{ c: 'gold', max: 3 },
  e_charm: { c: 'green', max: 2 },
  e_cheer: { c: 'green', max: 3 },
  e_clap:  { c: 'green', max: 1 },
}
const SKILL_IDS = Object.keys(SKILLS)

// ---------- helpers ----------
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)
const d2 = (ax, ay, bx, by) => (ax - bx) ** 2 + (ay - by) ** 2
const r1 = (v) => Math.round(v)
const beatIndex = (s, now) => Math.floor((now - s.t0) / BEAT)
const beatTime = (s, k) => s.t0 + k * BEAT

function lv(p, id) { return (p && p.skills && p.skills[id]) || 0 }
function colorCount(p, c) {
  let n = 0
  for (const id in p.skills) if (SKILLS[id].c === c) n += p.skills[id]
  return n
}
function setBonus(p, c) { return colorCount(p, c) >= 3 }
function teamPalette(s) {
  const colors = new Set()
  for (const p of Object.values(s.pl)) for (const id in p.skills) colors.add(SKILLS[id].c)
  return colors
}

function humans(s) { return Object.values(s.seats).filter((x) => x.kind === 'human') }

function newRound(s) {
  s.wave = 0
  s.en = {}
  s.ex = {}            // enemies extra (server only): prev pos, fuse, frozen...
  s.nextId = 1
  s.spawnLeft = { lantern: 0, kasa: 0 }
  s.spawnBeat = 0
  s.pending = []       // [{id, step, by}]
  s.chain = { n: 0, last: 0, relays: 0, by: null, pts: 0, owner: null }
  s.fever = { g: 0, until: 0 }
  s.score = 0
  s.fullN = 0
  s.victoryAt = 0
  s.maxChain = 0
  s.justN = 0
  s.slamN = 0
  s.marks = {}         // telegraphs: id -> {x,y,r,at,kind}
  s.boss = null
  s.picks = null
  s.result = null
  s.waveStart = 0
  for (const id in s.pl) resetPlayer(s, id)
  // a lone player gets more hearts: nobody can revive them
  const ids = Object.keys(s.pl)
  if (ids.length === 1) { s.pl[ids[0]].hp = 5; s.pl[ids[0]].max = 5 }
}

function resetPlayer(s, id) {
  const p = s.pl[id]
  const seat = s.seats[id]
  const a = (seat ? seat.slot : 0) * Math.PI / 2 + Math.PI / 4
  p.x = ARENA.w / 2 + Math.cos(a) * 50
  p.y = ARENA.h / 2 + Math.sin(a) * 40
  p.hp = 3; p.max = 3; p.down = false; p.inv = 0; p.rev = 0; p.selfRev = false
  p.skills = {}
  p.lastSlam = -1000000000; p.ch = 0; p.clap = 0; p.stun = 0
  p.chargeAt = null; p.aimAt = null; p.mv = null; p.kUntil = 0
  p.bot = { mode: 'hunt', target: null, plan: null, until: 0, relay: false }
}

function seatPlayer(s, player, ctx) {
  const used = new Set(Object.values(s.seats).map((x) => x.slot))
  let slot = 0
  while (used.has(slot)) slot++
  s.seats[player.id] = { name: String(player.name || 'Player').slice(0, 16), color: player.color || '#ffffff', kind: player.kind || 'human', slot, ready: false, joined: ctx.now }
  s.pl[player.id] = {}
  resetPlayer(s, player.id)
  if (s.phase === 'play' || s.phase === 'pick') {
    s.pl[player.id].inv = ctx.now + 3000
    if (s.phase === 'pick') rollPicks(s, player.id, ctx)
  }
  pickHost(s, ctx)
}

function pickHost(s, ctx) {
  const rs = ctx.roomStart
  if (rs && s.seats[rs.hostId]) { s.host = rs.hostId; return }
  if (s.host && s.seats[s.host] && s.seats[s.host].kind === 'human') return
  const hs = Object.entries(s.seats).filter(([, v]) => v.kind === 'human').sort((a, b) => a[1].joined - b[1].joined)
  s.host = hs.length ? hs[0][0] : (Object.keys(s.seats)[0] || null)
}

// ---------- spawning ----------
function spawnGroup(s, ctx, type, count) {
  const a = ctx.random() * Math.PI * 2
  const target = Object.values(s.pl).filter((p) => !p.down)
  const anchor = target[s.groupIndex++ % target.length] || { x: 380, y: 250 }
  const cx = clamp(anchor.x + Math.cos(a) * 155, 50, ARENA.w - 50)
  const cy = clamp(anchor.y + Math.sin(a) * 155, 50, ARENA.h - 50)
  for (let i = 0; i < count; i++) {
    const a = ctx.random() * Math.PI * 2, rr = 12 + ctx.random() * 48
    addEnemy(s, ctx, type, cx + Math.cos(a) * rr, cy + Math.sin(a) * rr)
  }
}

function addEnemy(s, ctx, type, x, y) {
  if (Object.keys(s.en).length >= MAX_ALIVE + 6) return null
  const id = (type === 'kasa' ? 'k' : type === 'boss' ? 'B' : 'l') + (s.nextId++)
  x = clamp(x, 16, ARENA.w - 16); y = clamp(y, 16, ARENA.h - 16)
  const hp = type === 'kasa' ? 3 : type === 'boss' ? bossHp(s) : 1
  s.en[id] = type === 'lantern' ? [r1(x), r1(y)] : [r1(x), r1(y), hp]
  s.ex[id] = { px: x, py: y, x, y, type, hp, born: ctx.now, frozen: 0, lit: false, hop: 0, slowUntil: 0 }
  return id
}

function bossHp(s) { return 70 + 35 * Math.max(0, Object.keys(s.pl).length - 1) }

function enemyR(type) { return type === 'kasa' ? 13 : type === 'boss' ? 36 : 9 }

// position at time t (hop interpolation from the last beat)
function epos(e, t) {
  const k = clamp((t - e.hop) / 220, 0, 1)
  const q = 1 - (1 - k) * (1 - k)
  return [e.px + (e.x - e.px) * q, e.py + (e.y - e.py) * q]
}

function nearestPlayer(s, x, y) {
  let best = null, bd = Infinity
  for (const id in s.pl) {
    const p = s.pl[id]
    if (p.down) continue
    const dd = d2(x, y, p.x, p.y)
    if (dd < bd) { bd = dd; best = p }
  }
  return best
}

// ---------- the beat ----------
function onBeat(s, ctx, k) {
  const now = beatTime(s, k)
  const wave = WAVES[s.wave - 1]
  // spawning
  if (wave && !wave.boss && (s.spawnLeft.lantern > 0 || s.spawnLeft.kasa > 0) && k >= s.spawnBeat) {
    const alive = Object.keys(s.en).length
    if (alive < MAX_ALIVE) {
      const n = Math.min(s.spawnLeft.lantern, wave.group + Object.keys(s.pl).length - 1, MAX_ALIVE - alive)
      if (n > 0) { spawnGroup(s, ctx, 'lantern', n); s.spawnLeft.lantern -= n }
      if (s.spawnLeft.kasa > 0 && (ctx.random() < 0.6 || s.spawnLeft.lantern === 0)) { spawnGroup(s, ctx, 'kasa', 1); s.spawnLeft.kasa-- }
    }
    s.spawnBeat = k + wave.every
  }
  // movement: everything hops on the beat
  const ids = Object.keys(s.en)
  const blueSlow = Object.values(s.pl).some((p) => setBonus(p, 'blue'))
  for (const id of ids) {
    const e = s.ex[id]
    if (!e || e.lit || e.type === 'boss') continue
    e.px = e.x; e.py = e.y; e.hop = now
    if (e.frozen > now) continue
    if (e.type === 'kasa' && e.jump) continue
    const t = nearestPlayer(s, e.x, e.y)
    if (!t) continue
    let dx = t.x - e.x, dy = t.y - e.y
    const dist = Math.hypot(dx, dy) || 1
    let step = e.type === 'kasa' ? (k % 2 === 0 ? 30 : 0) : 15
    if (s.wave === 1) step *= 0.8
    if (blueSlow) step *= 0.8
    if (e.slowUntil > now) step *= 0.4
    let mx = dx / dist * step, my = dy / dist * step
    // cohesion & separation among lanterns: they clump into crowds
    if (e.type === 'lantern') {
      let cx = 0, cy = 0, n = 0, sx = 0, sy = 0
      for (const j of ids) {
        if (j === id) continue
        const o = s.ex[j]
        if (!o || o.type === 'boss') continue
        const dd = d2(e.x, e.y, o.x, o.y)
        if (dd < 90 * 90) { cx += o.x; cy += o.y; n++ }
        if (dd < 17 * 17 && dd > 0.01) { const l = Math.sqrt(dd); sx += (e.x - o.x) / l; sy += (e.y - o.y) / l }
      }
      if (n) { mx += ((cx / n) - e.x) * 0.08; my += ((cy / n) - e.y) * 0.08 }
      mx += sx * 6; my += sy * 6
      mx += (ctx.random() - 0.5) * 6; my += (ctx.random() - 0.5) * 6
    }
    e.x = clamp(e.x + mx, 12, ARENA.w - 12)
    e.y = clamp(e.y + my, 12, ARENA.h - 12)
  }
  // kasa: telegraphed stomp, 2 beats ahead
  for (const id of ids) {
    const e = s.ex[id]
    if (!e || e.type !== 'kasa' || e.lit) continue
    if (e.jump && k >= e.jump.beat) {
      e.px = e.x; e.py = e.y; e.x = e.jump.x; e.y = e.jump.y; e.hop = now
      stomp(s, ctx, e.jump.x, e.jump.y, 46, 'land')
      delete s.marks[e.jump.mark]
      e.jump = null; e.cool = k + 4
      continue
    }
    if (!e.jump && (e.cool || 0) <= k && e.frozen <= now) {
      const t = nearestPlayer(s, e.x, e.y)
      if (t && d2(t.x, t.y, e.x, e.y) < 130 * 130) {
        const mid = 'm' + (s.nextId++)
        e.jump = { x: t.x, y: t.y, beat: k + 2, mark: mid }
        s.marks[mid] = { x: r1(t.x), y: r1(t.y), r: 46, at: beatTime(s, k + 2), k: 'land' }
      }
    }
  }
  if (s.boss) bossBeat(s, ctx, k)
  // revive and wave flow
  checkWave(s, ctx, k)
}

function stomp(s, ctx, x, y, r, kind) {
  ctx.broadcast({ t: kind, x: r1(x), y: r1(y), r })
  for (const id in s.pl) {
    const p = s.pl[id]
    if (p.down) continue
    if (d2(p.x, p.y, x, y) <= (r + PLAYER_R) ** 2) hurt(s, ctx, id, x, y)
  }
}

function bossBeat(s, ctx, k) {
  const b = s.ex[s.boss]
  if (!b) return
  const now = beatTime(s, k)
  const bar = Math.floor(k / 4)
  const cyc = Math.floor(bar / 3) % 3      // 3 bars per pattern
  const inBar = k % 12
  // drift slowly toward the crowd centre
  if (k % 2 === 0 && !b.dash) {
    b.px = b.x; b.py = b.y; b.hop = now
    const t = nearestPlayer(s, b.x, b.y)
    if (t) {
      const dx = t.x - b.x, dy = t.y - b.y, l = Math.hypot(dx, dy) || 1
      if (l > 150) { b.x += dx / l * 14; b.y += dy / l * 14 }
    }
  }
  if (b.dash) {
    if (k === b.dash.beat) {
      b.px = b.x; b.py = b.y; b.hop = now
      b.x = b.dash.x; b.y = b.dash.y
      b.dashAt = now
      delete s.marks[b.dash.mark]
      // line damage
      for (const id in s.pl) {
        const p = s.pl[id]
        if (p.down) continue
        if (segDist(p.x, p.y, b.px, b.py, b.x, b.y) < 36 + PLAYER_R) hurt(s, ctx, id, p.x, p.y)
      }
      ctx.broadcast({ t: 'dash', x: r1(b.x), y: r1(b.y) })
      b.dash = null
    }
    return
  }
  if (inBar !== 0) return
  if (cyc === 0) {
    // summon a ring of lanterns: fuel for chains
    const n = 8 + 2 * Object.keys(s.pl).length
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2
      addEnemy(s, ctx, 'lantern', b.x + Math.cos(a) * 90, b.y + Math.sin(a) * 70)
    }
    ctx.broadcast({ t: 'summon', x: r1(b.x), y: r1(b.y) })
  } else if (cyc === 1) {
    // fire rain: circles on players + random, land 4 beats later
    const spots = []
    for (const id in s.pl) if (!s.pl[id].down) spots.push([s.pl[id].x, s.pl[id].y])
    for (let i = 0; i < 4; i++) spots.push([60 + ctx.random() * (ARENA.w - 120), 60 + ctx.random() * (ARENA.h - 120)])
    for (const [x, y] of spots) {
      const mid = 'm' + (s.nextId++)
      s.marks[mid] = { x: r1(x), y: r1(y), r: 40, at: beatTime(s, k + 4), k: 'fire' }
    }
  } else {
    const t = nearestPlayer(s, b.x, b.y)
    if (t) {
      const dx = t.x - b.x, dy = t.y - b.y, l = Math.hypot(dx, dy) || 1
      const len = Math.min(420, l + 120)
      const tx = clamp(b.x + dx / l * len, 50, ARENA.w - 50), ty = clamp(b.y + dy / l * len, 50, ARENA.h - 50)
      const mid = 'm' + (s.nextId++)
      b.dash = { x: tx, y: ty, beat: k + 4, mark: mid }
      s.marks[mid] = { x: r1(b.x), y: r1(b.y), x2: r1(tx), y2: r1(ty), r: 36, at: beatTime(s, k + 4), k: 'dash' }
    }
  }
}

function segDist(px, py, ax, ay, bx, by) {
  const vx = bx - ax, vy = by - ay
  const l2 = vx * vx + vy * vy || 1
  const t = clamp(((px - ax) * vx + (py - ay) * vy) / l2, 0, 1)
  return Math.hypot(px - (ax + vx * t), py - (ay + vy * t))
}

function hurt(s, ctx, id, x, y) {
  const p = s.pl[id]
  const now = ctx.now
  if (!p || p.down || p.inv > now) return
  const wave = WAVES[s.wave - 1]
  if (wave && wave.teach) return          // the first wave only teaches
  p.hp -= 1
  p.inv = now + 1400
  p.stun = now + 350
  p.chargeAt = null; p.aimAt = null; p.ch = 0
  const dx = p.x - x, dy = p.y - y, l = Math.hypot(dx, dy) || 1
  p.x = clamp(p.x + dx / l * 26, 10, ARENA.w - 10); p.y = clamp(p.y + dy / l * 26, 10, ARENA.h - 10)
  p.kx = p.x; p.ky = p.y; p.kUntil = now + 300
  ctx.broadcast({ t: 'hurt', p: id, x: r1(x), y: r1(y) })
  if (p.hp <= 0) {
    if (setBonus(p, 'green') && !p.selfRev) {
      p.selfRev = true; p.hp = 1; p.inv = now + 2500
      ctx.broadcast({ t: 'revive', p: id, self: 1 })
      return
    }
    p.hp = 0; p.down = true; p.rev = 0
    ctx.broadcast({ t: 'down', p: id })
  }
}

// ---------- slams and chains ----------
function slamRadius(s, p, charge, just) {
  let r = 34 + 64 * charge
  r *= 1 + 0.15 * lv(p, 'r_slam')
  if (just) r *= 1.3
  // cheer from nearby allies
  let cheer = 0
  for (const id in s.pl) {
    const o = s.pl[id]
    if (o === p || o.down) continue
    if (d2(o.x, o.y, p.x, p.y) < 200 * 200) cheer = Math.max(cheer, lv(o, 'e_cheer'))
  }
  r *= 1 + 0.1 * cheer
  return r
}

function feverOn(s, now) { return s.fever.until > now }

function addFever(s, ctx, owner, v) {
  if (feverOn(s, ctx.now)) return
  let m = 1 + 0.25 * lv(owner, 'g_rake')
  m *= 1 + 0.1 * Math.max(0, teamPalette(s).size - 1)
  s.fever.g = Math.min(100, s.fever.g + v * m)
  if (s.fever.g >= 100) {
    s.fever.g = 0
    s.fever.until = ctx.now + FEVER_MS
    ctx.broadcast({ t: 'fever' })
  }
}

function doSlam(s, ctx, id, charge, just) {
  const p = s.pl[id]
  const now = ctx.now
  if (!p || p.down || now < p.stun || s.phase !== 'play' || now < s.t0) return
  if (p.chargeAt === null || now - p.lastSlam < 220) return
  charge = Math.min(clamp(Number(charge) || 0, 0, 1), (now - p.chargeAt + 40) / CHARGE_FULL)
  p.lastSlam = now
  p.chargeAt = null; p.aimAt = null; p.ch = 0
  if (charge < 0.16) return
  just = !!just && charge >= JUST_CHARGE / CHARGE_FULL
  const clapped = p.clap > now
  if (clapped) p.clap = 0
  s.slamN++
  if (just) s.justN++
  const r = slamRadius(s, p, charge, just)
  ctx.broadcast({ t: 'slam', p: id, x: r1(p.x), y: r1(p.y), r: r1(r), j: just ? 1 : 0, at: just ? beatTime(s, Math.round((now - s.t0) / BEAT)) : now })
  let hits = 0
  const chainLive = s.chain.by !== null && (s.pending.length > 0 || now - s.chain.last < CHAIN_GAP)
  const relay = just && chainLive && s.chain.by !== id && now - s.chain.lastSlam <= 2 * BEAT
  const parts = relay ? [...new Set([...s.chain.parts, id])] : [id]
  const depth = (just ? 2 : 1) + (relay ? parts.length : 0) + Number(clapped) + Number(setBonus(p, 'red'))
  const step = Math.floor((now - s.t0) / STEP) + 1
  for (const eid in s.en) {
    const e = s.ex[eid]
    if (!e || e.lit) continue
    const [ex, ey] = epos(e, now)
    const er = enemyR(e.type)
    if (d2(ex, ey, p.x, p.y) > (r + er) ** 2) continue
    hits++
    if (e.type === 'boss') { damageBoss(s, ctx, (just ? 5 : 2) + (relay ? 3 * (parts.length - 1) : 0), id); continue }
    if (e.type === 'kasa') {
      e.hp -= just ? 3 : 2
      s.en[eid][2] = Math.max(0, e.hp)
      if (e.hp > 0) { e.frozen = Math.max(e.frozen, now + BEAT); continue }
    }
    light(s, eid, step, id, depth)
  }
  // blue: pull the crowd in / freeze around
  const yoyo = lv(p, 'b_yoyo'), ice = lv(p, 'b_ice'), bell = lv(p, 'b_bell')
  if (yoyo || ice || (bell && just)) {
    for (const eid in s.en) {
      const e = s.ex[eid]
      if (!e || e.lit || e.type === 'boss') continue
      const dd = Math.sqrt(d2(e.x, e.y, p.x, p.y))
      if (yoyo && dd < r * 2.2 && dd > r * 0.6) {
        const pull = Math.min(dd - r * 0.5, 30 + 30 * yoyo)
        e.px = e.x; e.py = e.y; e.hop = now
        e.x -= (e.x - p.x) / dd * pull; e.y -= (e.y - p.y) / dd * pull
        s.en[eid][0] = r1(e.x); s.en[eid][1] = r1(e.y)
      }
      if (ice && dd < r * 1.7) e.frozen = Math.max(e.frozen, now + BEAT * (0.5 + 0.5 * ice))
      if (bell && just && dd < 170 + 60 * bell) e.frozen = Math.max(e.frozen, now + BEAT * 2)
    }
  }
  if (yoyo || ice || (bell && just)) {
    const radius = Math.round(Math.max(yoyo ? r * 2.2 : 0, ice ? r * 1.7 : 0, bell && just ? 170 + 60 * bell : 0))
    ctx.broadcast({ t: 'control', x: r1(p.x), y: r1(p.y), r: radius, pull: !!yoyo })
  }
  // red: stars fly out on JUST
  const star = lv(p, 'r_star')
  if (star && just) {
    const n = star * 2
    const rays = []
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2 + now * 0.001
      rays.push(r1(a * 100) / 100)
      let best = null, bd = Infinity
      for (const eid in s.en) {
        const e = s.ex[eid]
        if (!e || e.lit || e.type === 'boss') continue
        const vx = e.x - p.x, vy = e.y - p.y, l = Math.hypot(vx, vy)
        if (l > 260 || l < 4) continue
        const dot = (vx * Math.cos(a) + vy * Math.sin(a)) / l
        if (dot > 0.93 && l < bd) { bd = l; best = eid }
      }
      if (best) { hits++; light(s, best, step + 1, id, depth) }
    }
    ctx.broadcast({ t: 'stars', p: id, x: r1(p.x), y: r1(p.y), a: rays })
  }
  if (hits > 0) {
    if (relay) {
      s.chain.relays++
      ctx.broadcast({ t: 'relay', p: id, n: s.chain.relays, members: parts.length })
      addFever(s, ctx, p, 5 * parts.length)
    } else if (!chainLive) {
      s.chain = { n: 0, last: now, relays: 0, by: id, pts: 0, owner: id }
    }
    s.chain.by = id
    s.chain.parts = parts
    s.chain.lastSlam = now
    s.chain.last = now
    const bonus = lv(p, 'g_mallet') * 3
    if (just && bonus) { s.chain.n += bonus; s.chain.pts += bonus * 10; s.score += bonus * 10 }
    if (just && lv(p, 'e_clap')) for (const oid in s.pl) if (oid !== id) s.pl[oid].clap = now + BEAT * 4
    addFever(s, ctx, p, just ? 8 : 3)
  }
}

function light(s, eid, step, by, depth = 0) {
  const e = s.ex[eid]
  if (!e || e.lit) return
  e.lit = true
  e.by = by
  s.pending.push({ id: eid, step, by, depth })
}

function damageBoss(s, ctx, n, by) {
  const b = s.ex[s.boss]
  if (!b || b.hp <= 0) return
  b.hp -= n
  s.en[s.boss][2] = Math.max(0, b.hp)
  ctx.broadcast({ t: 'bhit', n })
  if (b.hp <= 0) {
    s.score += 5000
    ctx.broadcast({ t: 'bossDown', x: r1(b.x), y: r1(b.y) })
    delete s.en[s.boss]; delete s.ex[s.boss]
    s.boss = null
    // every remaining enemy pops
    const step = Math.floor((ctx.now - s.t0) / STEP) + 1
    for (const eid in s.en) light(s, eid, step + 1, by)
    s.victoryAt = ctx.now + BEAT * 6
  }
}

function processSteps(s, ctx) {
  const curStep = Math.floor((ctx.now - s.t0) / STEP)
  if (!s.pending.length) return
  const due = s.pending.filter((q) => q.step <= curStep)
  if (!due.length) return
  s.pending = s.pending.filter((q) => q.step > curStep)
  const pops = []
  const fever = feverOn(s, ctx.now)
  let bossDmg = 0
  for (const q of due) {
    const e = s.ex[q.id]
    if (!e) continue
    const owner = s.pl[q.by]
    let er = 38 * (1 + 0.2 * lv(owner, 'r_big'))
    if (owner && setBonus(owner, 'red')) er *= 1.2
    if (fever) er *= 1.25
    s.chain.n++
    s.waveLastPop = ctx.now
    s.chain.last = ctx.now
    let mult = (1 + 0.5 * s.chain.relays) * (fever ? 2 : 1)
    mult *= 1 + 0.25 * lv(owner, 'g_cat')
    if (owner && setBonus(owner, 'gold')) mult *= 1.5
    const pts = Math.round(10 * (1 + s.chain.n / 10) * mult)
    s.chain.pts += pts
    s.score += pts
    pops.push([r1(e.x), r1(e.y), e.type === 'kasa' ? 1 : 0, pts])
    if (e.jump) delete s.marks[e.jump.mark]
    delete s.en[q.id]; delete s.ex[q.id]
    addFever(s, ctx, owner, 1)
    if (!q.depth) continue
    // ignite neighbours on the next 16th
    for (const eid in s.en) {
      const o = s.ex[eid]
      if (!o || o.lit) continue
      const orr = enemyR(o.type)
      if (d2(o.x, o.y, e.x, e.y) > (er + orr) ** 2) continue
      if (o.type === 'boss') { bossDmg++; continue }
      if (o.type === 'kasa') {
        if (o.hitStep === curStep) continue
        o.hitStep = curStep
        o.hp -= 1; s.en[eid][2] = Math.max(0, o.hp)
        if (o.hp > 0) continue
      }
      light(s, eid, q.step + 1, q.by, q.depth - 1)
    }
  }
  if (pops.length) ctx.broadcast({ t: 'pop', n: s.chain.n, s: curStep, e: pops })
  if (bossDmg) damageBoss(s, ctx, Math.min(bossDmg, 4), s.chain.by)
  s.maxChain = Math.max(s.maxChain, s.chain.n)
}

function endChainIfIdle(s, ctx) {
  if (s.chain.n > 0 && !s.pending.length && ctx.now - s.chain.last > CHAIN_GAP) {
    ctx.broadcast({ t: 'chainEnd', n: s.chain.n, r: s.chain.relays, pts: s.chain.pts })
    s.chain = { n: 0, last: 0, relays: 0, by: null, pts: 0, owner: null }
  }
}

// ---------- waves, picks, results ----------
function startWave(s, ctx, w) {
  s.wave = w
  const def = WAVES[w - 1]
  const n = Object.keys(s.pl).length
  const scale = 0.75 + 0.25 * n
  s.phase = 'play'
  s.picks = null
  s.marks = {}
  const k = beatIndex(s, ctx.now)
  s.spawnBeat = Math.max(0, k + 1)
  s.groupIndex = 0
  s.waveLastPop = null
  s.comboBroken = false
  s.waveStart = ctx.now
  if (def.boss) {
    s.spawnLeft = { lantern: 0, kasa: 0 }
    const id = addEnemy(s, ctx, 'boss', ARENA.w / 2, 120)
    s.boss = id
    s.ex[id].hop = ctx.now
  } else {
    s.spawnLeft = { lantern: Math.round(def.lantern * scale), kasa: Math.round(def.kasa * scale) }
  }
  for (const id in s.pl) { const p = s.pl[id]; if (p.down) { p.down = false; p.hp = 1 } else if (w > 1) p.hp = Math.min(p.max, p.hp + 1); p.inv = ctx.now + 1500 }
  ctx.broadcast({ t: 'wave', w })
}

function checkWave(s, ctx, k) {
  if (s.phase !== 'play') return
  const def = WAVES[s.wave - 1]
  // wipe?
  const alive = Object.values(s.pl).filter((p) => !p.down)
  if (Object.keys(s.pl).length && !alive.length) return finish(s, ctx, false)
  if (def.boss) {
    if (!s.boss && s.victoryAt && ctx.now >= s.victoryAt && !s.pending.length) return finish(s, ctx, true)
    return
  }
  if (s.spawnLeft.lantern <= 0 && s.spawnLeft.kasa <= 0 && Object.keys(s.en).length === 0 && !s.pending.length) {
    if (!s.comboBroken && s.waveLastPop !== null) {
      s.fullN++
      s.score += 1000
    }
    s.chain = { n: 0, last: 0, relays: 0, by: null, pts: 0 }
    for (const p of Object.values(s.pl)) { p.chargeAt = null; p.aimAt = null; p.ch = 0 }
    s.phase = 'pick'
    for (const id in s.pl) rollPicks(s, id, ctx)
    s.pickUntil = ctx.now + 20000
    ctx.broadcast({ t: 'clear', w: s.wave, full: !s.comboBroken })
  }
}

function rollPicks(s, id, ctx) {
  if (!s.picks) s.picks = {}
  const p = s.pl[id]
  const pool = SKILL_IDS.filter((k) => lv(p, k) < SKILLS[k].max)
  const opts = []
  const owned = COLORS.filter((c) => colorCount(p, c) > 0).sort((a, b) => colorCount(p, b) - colorCount(p, a))[0]
  const matching = pool.filter((k) => SKILLS[k].c === owned)
  if (matching.length) {
    const k = matching[Math.floor(ctx.random() * matching.length)]
    opts.push(k); pool.splice(pool.indexOf(k), 1)
  }
  const team = teamPalette(s)
  if (team.size) {
    const missing = pool.filter((k) => !team.has(SKILLS[k].c))
    if (missing.length) {
      const k = missing[Math.floor(ctx.random() * missing.length)]
      opts.push(k); pool.splice(pool.indexOf(k), 1)
    }
  }
  while (opts.length < 3 && pool.length) {
    const colors = pool.filter((k) => opts.every((o) => SKILLS[o].c !== SKILLS[k].c))
    const k = colors.length ? colors[Math.floor(ctx.random() * colors.length)] : pool[Math.floor(ctx.random() * pool.length)]
    opts.push(k); pool.splice(pool.indexOf(k), 1)
  }
  s.picks[id] = { o: opts, c: -1, at: ctx.now }
}

function choose(s, ctx, id, i) {
  if (s.phase !== 'pick' || !s.picks || !s.picks[id]) return
  const pk = s.picks[id]
  if (pk.c >= 0 || !(i >= 0 && i < pk.o.length)) return
  pk.c = i
  const p = s.pl[id]
  const sk = pk.o[i]
  p.skills[sk] = (p.skills[sk] || 0) + 1
  if (sk === 'e_charm') { p.max += 1; p.hp = p.max }
}

function finish(s, ctx, win) {
  s.phase = 'result'
  const seats = {}
  for (const id in s.seats) seats[id] = { sk: s.pl[id] ? s.pl[id].skills : {} }
  s.result = { win, score: s.score, wave: s.wave, maxChain: s.maxChain, full: s.fullN, just: s.slamN ? Math.round(100 * s.justN / s.slamN) : 0, seats }
  s.en = {}; s.ex = {}; s.pending = []; s.marks = {}; s.boss = null
  s.resultAt = ctx.now
  ctx.broadcast({ t: 'result', win })
  ctx.end()
}

function startRound(s, ctx) {
  newRound(s)
  // the song starts on the next bar so every screen lines up
  s.t0 = ctx.now + 1200
  s.lastBeat = -1
  s.round = (s.round || 0) + 1
  startWave(s, ctx, 1)
  for (const id in s.seats) s.seats[id].ready = false
  ctx.broadcast({ t: 'go', r: s.round })
}

// ---------- bot brain (also drives pal seats between their own decisions) ----------
function botThink(s, id, ctx) {
  const p = s.pl[id]
  const b = p.bot
  const now = ctx.now
  if (s.phase === 'lobby') {
    const seat = s.seats[id]
    if (seat && !seat.ready && now - seat.joined > 1500) return { type: 'ready', v: true }
    return undefined
  }
  if (s.phase === 'pick') {
    const pk = s.picks && s.picks[id]
    if (pk && pk.c < 0 && now - pk.at > 1600 + (seatSlot(s, id) * 500)) return { type: 'pick', i: botPick(s, id) }
    return undefined
  }
  if (s.phase !== 'play' || p.down || now < p.stun) return undefined
  const fullR = slamRadius(s, p, 1, false)
  // where to go
  let tx = p.x, ty = p.y
  const fleeing = danger(s, p.x, p.y, now)
  const downAlly = Object.entries(s.pl).find(([oid, o]) => oid !== id && o.down)
  if (fleeing) { tx = p.x + fleeing[0] * 80; ty = p.y + fleeing[1] * 80 }
  else if (b.plan && b.until > now) { tx = b.plan.x; ty = b.plan.y }
  else if (downAlly && (b.mode === 'support' || d2(downAlly[1].x, downAlly[1].y, p.x, p.y) < 380 * 380)) { tx = downAlly[1].x; ty = downAlly[1].y }
  else if (s.boss && s.ex[s.boss]) {
    const boss = s.ex[s.boss]
    const a = seatSlot(s, id) * Math.PI / 2 + Math.PI / 4
    tx = boss.x + Math.cos(a) * 83; ty = boss.y + Math.sin(a) * 83
  } else if (b.mode === 'support') {
    const h = Object.entries(s.pl).find(([oid, o]) => oid !== id && !o.down && s.seats[oid] && s.seats[oid].kind === 'human')
    if (h) { tx = h[1].x + 50; ty = h[1].y + 30 }
  } else {
    // go to the edge of the densest nearby crowd
    let best = null, bestN = 0
    const ens = Object.values(s.ex)
    for (let i = 0; i < ens.length; i += 3) {
      const e = ens[i]
      if (e.lit) continue
      let n = 0
      for (const o of ens) if (!o.lit && d2(o.x, o.y, e.x, e.y) < 60 * 60) n++
      n -= Math.sqrt(d2(e.x, e.y, p.x, p.y)) / 220
      if (n > bestN) { bestN = n; best = e }
    }
    if (best) {
      const dx = p.x - best.x, dy = p.y - best.y, l = Math.hypot(dx, dy) || 1
      const keep = fullR * 0.55
      const a = seatSlot(s, id) * Math.PI / 2
      tx = best.x + dx / l * keep + Math.cos(a) * 22; ty = best.y + dy / l * keep + Math.sin(a) * 22
    } else { tx = ARENA.w / 2; ty = ARENA.h / 2 }
  }
  // decide to charge
  if (!fleeing && p.chargeAt === null && now >= s.t0 - BEAT && now - p.lastSlam > 220) {
    let inR = 0, close = 0
    for (const eid in s.ex) {
      const e = s.ex[eid]
      if (e.lit) continue
      const dd = d2(e.x, e.y, p.x, p.y)
      if (dd < (fullR * 0.9) ** 2) inR += e.type === 'boss' ? 4 : 1
      if (dd < 34 * 34) close++
    }
    const hasHuman = humans(s).length > 0
    const want = inR >= 1 || close > 0 || b.relay
    if (want && (!hasHuman || s.wave !== 1 || close > 0 || inR >= 3 || s.spawnLeft.lantern === 0)) {
      return { type: 'slam' }
    }
  }
  for (const oid in s.pl) {
    if (oid === id) continue
    const o = s.pl[oid], dd = d2(o.x, o.y, p.x, p.y)
    if (dd < 26 * 26 && dd > 0.01) { const l0 = Math.sqrt(dd); tx += (p.x - o.x) / l0 * 30; ty += (p.y - o.y) / l0 * 30 }
  }
  const dx = tx - p.x, dy = ty - p.y, l = Math.hypot(dx, dy)
  if (l < 6) return { type: 'move', dx: 0, dy: 0 }
  return { type: 'move', dx: Math.round(dx / l * 100) / 100, dy: Math.round(dy / l * 100) / 100 }
}

function seatSlot(s, id) { return (s.seats[id] && s.seats[id].slot) || 0 }

function danger(s, x, y, now) {
  let vx = 0, vy = 0, hit = false
  for (const mid in s.marks) {
    const m = s.marks[mid]
    if (m.k === 'dash') {
      const dd = segDist(x, y, m.x, m.y, m.x2, m.y2)
      if (dd < m.r + 24) {
        const ax = m.x2 - m.x, ay = m.y2 - m.y, l = Math.hypot(ax, ay) || 1
        vx += -ay / l; vy += ax / l; hit = true
      }
    } else if (d2(x, y, m.x, m.y) < (m.r + 22) ** 2) {
      const dx = x - m.x, dy = y - m.y, l = Math.hypot(dx, dy) || 1
      vx += dx / l; vy += dy / l; hit = true
    }
  }
  if (!hit) return null
  const l = Math.hypot(vx, vy) || 1
  return [vx / l, vy / l]
}

function botPick(s, id) {
  const p = s.pl[id]
  const pk = s.picks[id]
  const has = {}
  for (const oid in s.pl) if (oid !== id) for (const k in s.pl[oid].skills) has[SKILLS[k].c] = true
  let best = 0, bv = -Infinity
  pk.o.forEach((k, i) => {
    const c = SKILLS[k].c
    let v = colorCount(p, c) * 1.2 + (has[c] ? 0 : 0.8) + (lv(p, k) ? 0.5 : 0)
    if (colorCount(p, c) === 2) v += 2
    if (v > bv) { bv = v; best = i }
  })
  return best
}

// ---------- public state ----------
function publish(s, ctx) {
  const seats = {}
  for (const id in s.seats) {
    const v = s.seats[id]
    seats[id] = { n: v.name, c: v.color, k: v.kind, s: v.slot, r: v.ready ? 1 : 0 }
  }
  const pl = {}
  for (const id in s.pl) {
    const p = s.pl[id]
    pl[id] = { x: r1(p.x), y: r1(p.y), hp: p.hp, mx: p.max, dn: p.down ? 1 : 0, rv: p.down ? Math.round(p.rev * 10) / 10 : 0, ch: p.ch ? p.aimAt || 1 : 0, f: p.f || 0, sk: p.skills, inv: p.inv }
  }
  const out = { v: RULES, ph: s.phase, host: s.host, seats, round: s.round || 0 }
  if (s.phase === 'lobby') out.cd = s.countdown || 0
  if (s.phase === 'play' || s.phase === 'pick') {
    Object.assign(out, {
      t0: s.t0, wave: s.wave, pl, en: s.en, mk: s.marks,
      ch: { n: s.chain.n, r: s.chain.relays, by: s.chain.by },
      fv: { g: Math.round(s.fever.g), u: s.fever.until }, sc: s.score,
      left: s.spawnLeft.lantern + s.spawnLeft.kasa + Object.keys(s.en).length,
      fc: s.wave < 5 && !s.comboBroken,
    })
    if (s.phase === 'pick') { out.pk = s.picks; out.pu = s.pickUntil }
  }
  if (s.phase === 'result') { out.res = s.result; out.pl = pl }
  ctx.setPublic(out)
}

// ---------- the module ----------
export default {
  maxPlayers: MAX_SEATS,
  tickRate: 20,
  immediateMessages: true,

  instructions:
    'Co-op rhythm brawler at a night festival. Lantern ghosts hop toward players on every beat (120 BPM). ' +
    'Your seat moves by itself; you steer it with actions. "slam" smashes the ground around you; enemies hit explode and ignite neighbours in a chain. ' +
    'A charged slam on the beat is JUST. Land a JUST after a teammate within two beats for a stronger RELAY. ' +
    'Avoid red circles (enemy landings, boss fire) and the boss dash line. Stand next to a downed teammate to revive them. ' +
    'Between waves pick one skill from view.choices (colors: red=explosions, blue=control, gold=score, green=team). Three of one color gives a set bonus. ' +
    'Read view.you, view.allies, view.enemies (nearest, with distance), view.marks, view.chain, view.phase.',
  actions: {
    slam: { description: 'Charge a slam for the next valid beat (works best when enemies are close).', input: objectSchema({}) },
    move_to: { description: 'Walk to a point in the 760x500 plaza for a few seconds.', input: objectSchema({ x: { type: 'number', minimum: 0, maximum: 760 }, y: { type: 'number', minimum: 0, maximum: 500 } }) },
    set_style: { description: 'hunt = chase the biggest crowds; support = stay near the human players and revive them.', input: objectSchema({ style: { type: 'string', enum: ['hunt', 'support'] } }) },
    relay: { description: 'Slam as soon as any enemy is in range, to relay a teammate\'s chain.', input: objectSchema({}) },
    pick: { description: 'Between waves: choose one of view.choices by index (0-2).', input: objectSchema({ i: { type: 'integer', minimum: 0, maximum: 2 } }) },
    ready: { description: 'In the lobby: mark yourself ready.', input: objectSchema({}) },
  },

  init(ctx) {
    return { phase: 'lobby', seats: {}, pl: {}, host: null, t0: ctx.now, wave: 0, en: {}, ex: {}, marks: {}, pending: [], chain: { n: 0, last: 0, relays: 0, by: null, pts: 0 }, fever: { g: 0, until: 0 }, score: 0, spawnLeft: { lantern: 0, kasa: 0 }, nextId: 1, round: 0, countdown: 0 }
  },

  join(state, player, ctx) {
    if (state.seats[player.id]) { state.seats[player.id].kind = player.kind || state.seats[player.id].kind; return }
    if (Object.keys(state.seats).length >= MAX_SEATS) return
    seatPlayer(state, player, ctx)
    publish(state, ctx)
  },

  leave(state, player, ctx) {
    delete state.seats[player.id]
    delete state.pl[player.id]
    if (state.picks) delete state.picks[player.id]
    pickHost(state, ctx)
    publish(state, ctx)
  },

  message(state, player, data, ctx) {
    if (!data || typeof data !== 'object') return
    const s = state
    const id = player.id
    const p = s.pl[id]
    const seat = s.seats[id]
    if (!seat || !p) return
    const now = ctx.now
    switch (data.type) {
      case 'pos': {   // people: client-side movement, validated here
        if (s.phase !== 'play' || p.down) return
        if (p.kUntil > now) return
        const x = Number(data.x), y = Number(data.y)
        if (!Number.isFinite(x) || !Number.isFinite(y)) return
        const dt = Math.max(0.05, (now - (p.posAt || now - 100)) / 1000)
        const maxD = SPEED * 1.35 * dt + 12
        let dx = x - p.x, dy = y - p.y
        const l = Math.hypot(dx, dy)
        if (l > maxD) { dx = dx / l * maxD; dy = dy / l * maxD }
        p.x = clamp(p.x + dx, 8, ARENA.w - 8); p.y = clamp(p.y + dy, 8, ARENA.h - 8)
        p.f = Math.round(Number(data.f) * 100) / 100 || 0
        p.posAt = now
        break
      }
      case 'move': {  // bots and pals: a direction, integrated in tick
        const dx = clamp(Number(data.dx) || 0, -1, 1), dy = clamp(Number(data.dy) || 0, -1, 1)
        p.mv = [dx, dy]
        break
      }
      case 'charge':
      case 'slam':
        if (s.phase !== 'play' || p.down || p.stun > now) break
        if (seat.kind === 'human' && data.type === 'slam') {
          doSlam(s, ctx, id, data.c, data.j)
        } else if (p.chargeAt === null && now - p.lastSlam >= 220) {
          p.chargeAt = now
          p.ch = 1
          if (seat.kind !== 'human') {
            p.bot.relay = false
            let k = Math.ceil((now + JUST_CHARGE + 50 - s.t0) / BEAT)
            if (s.boss && Object.keys(s.pl).length > 1 && k % 2 !== seat.slot % 2) k++
            p.aimAt = beatTime(s, Math.max(0, k))
          }
        }
        break
      case 'cancel':
        p.chargeAt = null; p.aimAt = null; p.ch = 0
        break
      case 'move_to':
        p.bot.plan = { x: clamp(Number(data.x) || 0, 10, ARENA.w - 10), y: clamp(Number(data.y) || 0, 10, ARENA.h - 10) }
        p.bot.until = now + 4000
        break
      case 'set_style':
        if (data.style === 'hunt' || data.style === 'support') p.bot.mode = data.style
        break
      case 'relay':
        p.bot.relay = true
        break
      case 'pick':
        choose(s, ctx, id, Math.floor(Number(data.i)))
        break
      case 'ready':
        if (s.phase === 'lobby') seat.ready = data.v === undefined ? true : !!data.v
        break
      case 'start':
        if (s.phase === 'lobby' && id === s.host) startRound(s, ctx)
        break
      case 'again':
        if (s.phase === 'result') { s.phase = 'lobby'; s.countdown = 0; for (const k in s.seats) s.seats[k].ready = false }
        if (s.phase === 'lobby' && id !== s.host) seat.ready = true
        break
    }
  },

  tick(state, dt, ctx) {
    const s = state
    const now = ctx.now
    if (s.phase === 'lobby') {
      const hs = humans(s)
      const ready = hs.filter((h) => h.ready).length
      const n = Object.keys(s.seats).length
      if (n === 0) { s.countdown = 0 }
      else if (hs.length === 0) { if (!s.countdown) s.countdown = now + 3000 }        // bots only (relay screens)
      else if (ready === hs.length && s.seats[s.host]?.ready) { if (!s.countdown || s.countdown > now + 3000) s.countdown = now + 3000 }
      else if (s.seats[s.host]?.ready && ready * 2 >= hs.length) { if (!s.countdown) s.countdown = now + 10000 }
      else s.countdown = 0
      if (s.countdown && now >= s.countdown) { s.countdown = 0; startRound(s, ctx) }
    } else if (s.phase === 'play') {
      // bots / pals movement
      for (const id in s.pl) {
        const p = s.pl[id]
        if (p.mv && !p.down && !(p.kUntil > now)) {
          const slow = p.ch ? 0.5 : 1
          p.x = clamp(p.x + p.mv[0] * SPEED * slow * dt, 8, ARENA.w - 8)
          p.y = clamp(p.y + p.mv[1] * SPEED * slow * dt, 8, ARENA.h - 8)
          if (p.mv[0] || p.mv[1]) p.f = Math.round(Math.atan2(p.mv[1], p.mv[0]) * 100) / 100
        }
      }
      for (const id in s.pl) {
        const p = s.pl[id]
        if (p.aimAt !== null && now >= p.aimAt) {
          const charge = clamp((p.aimAt - p.chargeAt) / CHARGE_FULL, 0, 1)
          doSlam(s, ctx, id, charge, true)
        }
      }
      const k = beatIndex(s, now)
      if (now >= s.t0) {
        if (s.lastBeat < 0) s.lastBeat = k - 1
        while (s.lastBeat < k) { s.lastBeat++; onBeat(s, ctx, s.lastBeat) }
      }
      if (s.wave < 5 && s.waveLastPop !== null && now - s.waveLastPop >= CHAIN_GAP &&
          (s.spawnLeft.lantern || s.spawnLeft.kasa || Object.keys(s.en).length)) s.comboBroken = true
      processSteps(s, ctx)
      endChainIfIdle(s, ctx)
      // contact damage + revives
      for (const id in s.pl) {
        const p = s.pl[id]
        if (p.down) {
          let helper = false
          for (const oid in s.pl) { const o = s.pl[oid]; if (oid !== id && !o.down && d2(o.x, o.y, p.x, p.y) < 46 * 46) helper = true }
          p.rev = helper ? p.rev + dt / 2 : Math.max(0, p.rev - dt / 4)
          if (p.rev >= 1) { p.down = false; p.hp = Math.max(1, Math.floor(p.max / 2)); p.inv = now + 2000; p.rev = 0; ctx.broadcast({ t: 'revive', p: id }) }
          continue
        }
        if (p.inv > now) continue
        for (const eid in s.ex) {
          const e = s.ex[eid]
          if (e.lit) continue
          const [ex, ey] = epos(e, now)
          if (d2(ex, ey, p.x, p.y) < (enemyR(e.type) + PLAYER_R - 3) ** 2) { hurt(s, ctx, id, ex, ey); break }
        }
      }
      // telegraphed fire lands
      for (const mid in s.marks) {
        const m = s.marks[mid]
        if (m.k === 'fire' && now >= m.at) { delete s.marks[mid]; stomp(s, ctx, m.x, m.y, m.r, 'fire') }
      }
      // keep enemy positions in sync for screens
      for (const eid in s.en) { const e = s.ex[eid]; if (e) { s.en[eid][0] = r1(e.x); s.en[eid][1] = r1(e.y) } }
      checkWave(s, ctx, k)
    } else if (s.phase === 'pick') {
      const all = Object.keys(s.pl).every((id) => s.picks && s.picks[id] && s.picks[id].c >= 0)
      if (all || now >= s.pickUntil) {
        if (s.picks) for (const id in s.picks) if (s.picks[id].c < 0) choose(s, ctx, id, botPick(s, id))
        startWave(s, ctx, s.wave + 1)
      }
    } else if (s.phase === 'result') {
      // relay screens with only bots start again by themselves
      if (humans(s).length === 0 && now - s.resultAt > 8000) { s.phase = 'lobby'; s.countdown = 0 }
    }
    publish(s, ctx)
  },

  view(state, player) {
    const s = state
    const p = s.pl[player.id]
    if (!p) return { phase: s.phase }
    const v = { phase: s.phase, wave: s.wave, you: { x: r1(p.x), y: r1(p.y), hearts: p.hp, down: p.down, skills: p.skills, style: p.bot.mode } }
    v.allies = Object.entries(s.pl).filter(([id]) => id !== player.id).map(([id, o]) => ({ name: s.seats[id] && s.seats[id].name, x: r1(o.x), y: r1(o.y), hearts: o.hp, down: o.down, skills: o.skills }))
    if (s.phase === 'play') {
      v.enemies = Object.values(s.ex).map((e) => ({ type: e.type, x: r1(e.x), y: r1(e.y), dist: r1(Math.hypot(e.x - p.x, e.y - p.y)), hp: e.hp })).sort((a, b) => a.dist - b.dist).slice(0, 15)
      v.enemiesLeft = s.spawnLeft.lantern + s.spawnLeft.kasa + Object.keys(s.en).length
      v.marks = Object.values(s.marks).map((m) => ({ kind: m.k, x: m.x, y: m.y, r: m.r }))
      v.chain = { count: s.chain.n, relays: s.chain.relays, players: s.chain.parts || [], fullComboPossible: s.wave < 5 && !s.comboBroken }
      v.teamColors = teamPalette(s).size
      v.fever = Math.round(s.fever.g)
    }
    if (s.phase === 'pick' && s.picks && s.picks[player.id]) {
      const pk = s.picks[player.id]
      v.choices = pk.o.map((k) => ({ id: k, color: SKILLS[k].c, level: lv(p, k) }))
      v.picked = pk.c
    }
    if (s.phase === 'result') v.result = s.result && { win: s.result.win, score: s.result.score }
    return v
  },

  bot(state, player, ctx) {
    if (!state.pl[player.id]) return undefined
    return botThink(state, player.id, ctx)
  },
}
