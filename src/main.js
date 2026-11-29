// バクレツ縁日ナイト — client
import { messages } from './messages.js'
import * as A from './audio.js'
import { loadStacks, loadImage, recolor, tintCostume, whiten, drawStack, stackHeight, TILT } from './stack.js'

const BEAT = A.BEAT, STEP = A.STEP
const JUST_CHARGE = 320, JUST_WINDOW = 75
const ARENA = { w: 760, h: 500 }
const SLOT_HUE = [null, 220, 44, 140]
const SLOT_CSS = ['#ff5a4e', '#5b8cff', '#ffc531', '#4fd68a']
const SKILL_COLOR = { r_big: 'red', r_slam: 'red', r_star: 'red', b_ice: 'blue', b_yoyo: 'blue', b_bell: 'blue', g_cat: 'gold', g_rake: 'gold', g_mallet: 'gold', e_charm: 'green', e_cheer: 'green', e_clap: 'green' }
const COLOR_CSS = { red: '#ff5a4e', blue: '#5b8cff', gold: '#e0a91c', green: '#2fb36a' }
const FIRE = ['#ffd54a', '#ff4f9a', '#7fe8c8', '#ffab4c', '#b98aff', '#ffffff', '#ff6b5b']
const $ = (id) => document.getElementById(id)

// ---------------- SDK ----------------
const palcade = await Palcade.init({ startScreen: true })
const text = await palcade.i18n.create({ messages })
const t = (k, v) => text.t(k, v)
const analytics = palcade.world.analytics
analytics.logOnboardingFunnelStep(1, 'Loaded')

// ---------------- canvases ----------------
const wc = $('world'), wg = wc.getContext('2d')
const fc = $('fx'), fg = fc.getContext('2d')
let P = 2, W = 320, H = 180, DPR = 1
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1)
  P = Math.max(2, Math.round(innerHeight / 340))
  W = Math.ceil(innerWidth / P); H = Math.ceil(innerHeight / P)
  wc.width = W; wc.height = H
  fc.width = Math.round(innerWidth * DPR); fc.height = Math.round(innerHeight * DPR)
  wg.imageSmoothingEnabled = false
}
addEventListener('resize', resize)
resize()

// ---------------- shared state ----------------
let room = null, st = null, myId = null, screen = 'title', spectator = false
let cardsKey = ''
let padMove = { x: 0, y: 0 }

// ---------------- title first, then load ----------------
let titleT = 0
function renderText() {
  document.documentElement.lang = text.locale
  document.title = t('title')
  for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t)
  $('menuBtn').setAttribute('aria-label', t('paused'))
  $('logo').innerHTML = ''
  const [l1, l2] = text.locale === 'ja' ? ['バクレツ', '縁日ナイト'] : ['BAKURETSU', 'Festival Night']
  const s1 = document.createElement('span'); s1.className = 'l1'; s1.textContent = l1
  const s2 = document.createElement('span'); s2.className = 'l2'; s2.textContent = l2
  $('logo').append(s1, s2)
  const mt = A.isMuted() ? t('unmute') : t('mute')
  $('muteBtn').textContent = mt; $('menuMute').textContent = mt
  if (loaded) $('playBtn').disabled = false
  $('loadTxt').textContent = loaded ? '' : t('loading', { p: Math.round(loadP * 100) })
  refreshDynamic()
}
text.onChange(renderText)
let loaded = false, loadP = 0
renderText()
let loadingFrame
function animateLoading(now) {
  const glow = 24 + 12 * Math.sin(now * 0.004)
  $('logo').style.filter = `drop-shadow(0 0 ${glow}px #ff5b9d88)`
  loadingFrame = requestAnimationFrame(animateLoading)
}
loadingFrame = requestAnimationFrame(animateLoading)
await palcade.ready()

const total = { n: 0, done: 0 }
function bump() { total.done++; loadP = total.done / Math.max(1, total.n); $('loadFill').style.width = (loadP * 100).toFixed(0) + '%'; $('loadTxt').textContent = t('loading', { p: Math.round(loadP * 100) }) }
const SAMPLES = { slam: 'audio/slam.mp3', pop: 'audio/pop.mp3', coin: 'audio/coin.mp3', cheer: 'audio/cheer.mp3', poof: 'audio/poof.mp3', hurt: 'audio/hurt.mp3', kuji: 'audio/kuji.mp3' }
total.n = 11 + Object.keys(SAMPLES).length + 2
let groundPat = null, portraitImg = null
const portraits = []
await Promise.all([
  loadStacks('assets/stacks/', bump),
  A.loadSamples(SAMPLES, bump),
  loadImage('assets/ground.png').then((img) => { groundPat = makeGround(img); bump() }),
  loadImage('assets/portrait.png').then((img) => { portraitImg = img; bump() }),
])
for (let i = 1; i < 4; i++) recolor('player', 'player' + i, SLOT_HUE[i])
for (const n of ['lantern', 'kasa', 'boss']) whiten(n, n + '_w')
for (let i = 0; i < 4; i++) portraits.push(recolorImage(portraitImg, SLOT_HUE[i]))
cancelAnimationFrame(loadingFrame)
$('logo').style.filter = ''
loaded = true
renderText()

function makeGround(img) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height
  const g = c.getContext('2d')
  g.drawImage(img, 0, 0)
  g.globalCompositeOperation = 'multiply'; g.fillStyle = '#9d86c4'; g.fillRect(0, 0, c.width, c.height)
  g.globalCompositeOperation = 'source-over'
  return wg.createPattern(c, 'repeat')
}
function recolorImage(img, hue) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height
  const g = c.getContext('2d'); g.drawImage(img, 0, 0)
  if (hue !== null) tintCostume(g, c.width, c.height, hue, (x, y) => {
    if (y >= 87) return 'coat'
    if (y < 41 || (y < 71 && (x < 17 || x > 78))) return 'hair'
    return null
  })
  return c.toDataURL()
}

// ---------------- UI helpers ----------------
function show(id, on = true) { $(id).classList.toggle('hidden', !on) }
let toastTimer = 0
function toast(msg) { const el = $('toast'); el.textContent = msg; el.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2200) }
function banner(msg) { const el = $('banner'); el.textContent = msg; el.classList.remove('show'); void el.offsetWidth; el.classList.add('show') }
function toggleMute() { A.setMuted(!A.isMuted()); renderText() }
function toggleLang() { A.sfx.click(); text.setLocale(text.locale === 'ja' ? 'en' : 'ja') }
$('langBtn').onclick = toggleLang; $('menuLang').onclick = toggleLang
$('muteBtn').onclick = toggleMute; $('menuMute').onclick = toggleMute
$('howBtn').onclick = () => { A.unlock(); A.sfx.click(); show('how') }
$('menuHow').onclick = () => { A.sfx.click(); show('how') }
$('howClose').onclick = () => { A.sfx.click(); show('how', false) }
$('menuBtn').onclick = () => openMenu()
$('resumeBtn').onclick = () => { A.sfx.click(); show('menu', false) }
function openMenu() { if (screen === 'title') return; A.sfx.click(); show('menu', $('menu').classList.contains('hidden')) }

// ---------------- room ----------------
let startedFor = null, lastPhase = null, lastRound = 0, wantLobby = false
let startRequest = null
const scoreSubmitted = new Set()
let onboard = { slam: false, just: false, wave: false, pick: false, done: false }

let devRoom = null
function missingPreviewRoom(error) {
  return /only on Palcade/i.test(String(error?.message)) ||
    (palcade.preview && /no multiplayer room here/i.test(String(error?.message)))
}
async function attachLocalRoom() {
  const { createLocalRoom } = await import('../tests/localroom.js')
  if (room) {
    try { await room.leave() } catch (e) {
      if (!missingPreviewRoom(e)) throw e
    }
    room = null
  }
  lastPhase = null; st = null
  devRoom = await createLocalRoom(palcade.player)
  attach(devRoom.room)
}
$('playBtn').onclick = async () => {
  A.unlock(); A.sfx.click()
  $('playBtn').disabled = true
  analytics.logOnboardingFunnelStep(2, 'Pressed play')
  try {
    if (!palcade.roomStart) { await palcade.gameservice.start(); startedFor = 'pre' }
    screen = 'lobby'
    show('title', false); show('lobby')
    $('lobbyMsg').textContent = t('connecting')
    try { attach(await palcade.room.join()) } catch (e) {
      if (!missingPreviewRoom(e)) throw e
      await attachLocalRoom()
    }
  } catch (e) {
    console.error(e); toast(t('startFailed'))
    $('playBtn').disabled = false; show('title'); show('lobby', false); screen = 'title'
  }
}

function attach(r) {
  room = r
  if (r !== devRoom?.room) devRoom = null
  myId = r.me.id
  spectator = !!r.spectator
  r.on('state', onState)
  r.on('message', onMsg)
  r.on('reconnected', () => { myId = room.me.id; if (room.state) onState(room.state) })
  r.on('disconnected', () => { keys.clear(); local.charging = false })
  r.on('closed', () => { toast('…'); room = null; st = null; screen = 'title'; show('title'); for (const id of ['lobby', 'picks', 'results', 'hud', 'menu']) show(id, false); $('playBtn').disabled = false; A.setMusic('title') })
  if (r.state) onState(r.state)
}

function serverNow() { return room ? room.serverNow() : Date.now() }

async function onState(s) {
  if (!s || typeof s !== 'object') return
  st = s
  const ph = s.ph
  if (s.t0 && (spectator || startedFor === s.round)) A.setMusic(ph === 'play' || ph === 'pick' ? 'play' : 'title', s.t0)
  syncEnemies(s)
  syncPlayers(s)
  if (ph !== lastPhase || s.round !== lastRound) {
    const prev = lastPhase
    lastPhase = ph
    const newRound = s.round !== lastRound
    lastRound = s.round
    if (ph === 'lobby') {
      A.setMusic('title')
      if (screen !== 'results' || wantLobby || spectator) enterLobby()
    } else if (ph === 'play') {
      if (newRound || prev === 'lobby' || prev === 'result' || prev === null) {
        try { await beginRound(s) } catch (e) {
          console.error(e); toast(t('startFailed')); lastPhase = null
          return
        }
      }
      show('picks', false)
      screen = spectator ? 'spectate' : 'play'
    } else if (ph === 'pick') {
      if (screen !== 'play' && !spectator && startedFor !== s.round) return
      if (!spectator) { show('picks'); screen = 'pick'; pickSel = 0; lastPickKey = ''; lastPickOpts = ''; A.sfx.kuji() }
    } else if (ph === 'result') {
      showResults(s)
    }
  }
  if (screen === 'lobby') renderLobby()
  if (screen === 'pick') renderPicks()
  if (st.pl && myId && st.pl[myId] && local.needsSpawn) { local.x = st.pl[myId].x; local.y = st.pl[myId].y; local.needsSpawn = false }
}

function enterLobby() {
  screen = spectator ? 'spectate' : 'lobby'
  show('results', false); show('picks', false); show('hud', !!spectator)
  if (!spectator) show('lobby')
  wantLobby = false
  renderLobby()
}

async function startServiceFor(round) {
  if (startedFor === 'pre') startedFor = round
  if (startedFor === round) return
  if (!startRequest) {
    startRequest = palcade.gameservice.start().then(() => { startedFor = round })
      .finally(() => { startRequest = null })
  }
  await startRequest
}

async function beginRound(s) {
  if (!spectator) {
    await startServiceFor(s.round)
    local.needsSpawn = true
    if (st.pl && st.pl[myId]) { local.x = st.pl[myId].x; local.y = st.pl[myId].y; local.needsSpawn = false }
    roundFunnel = crypto.randomUUID()
    analytics.logFunnelStep('Round', roundFunnel, 1, 'Round started')
  }
  show('lobby', false); show('results', false); show('title', false)
  show('hud'); show('touch', isTouch && !spectator)
  A.setMusic('play', s.t0)
  remoteSlams.length = 0; lastRemoteAccent = null
  ents.clear(); dying.length = 0; parts.length = 0; rings.length = 0; texts.length = 0
  chainUI.n = 0; chainUI.relay = null; chainUI.endAt = 0
  popQueue.length = 0
  show('chainbox', false); $('relayLbl').textContent = ''
  camRot.target = 0
}
let roundFunnel = null

// ---------------- messages ----------------
const popQueue = [], remoteSlams = []
let lastRemoteAccent = null
function onMsg(d) {
  if (!d || typeof d !== 'object') return
  const now = A.heardNow()
  switch (d.t) {
    case 'slam': {
      if (d.p === myId) { local.serverR = d.r; break }
      if (d.j && lastRemoteAccent !== d.at) {
        lastRemoteAccent = d.at
        A.sfx.slam(true, 1, Math.max(A.ac.currentTime, A.audioAt(d.at)), 0.35)
      }
      remoteSlams.push(d)
      break
    }
    case 'pop': {
      // quantize to the next 16th the player hears
      const at = Math.ceil((now - st.t0) / STEP) * STEP + st.t0
      popQueue.push({ at, n: d.n, e: d.e })
      for (const [x, y] of d.e) markDying(x, y)
      break
    }
    case 'control': {
      ringFx(d.x, d.y, d.pull ? d.r : 12, d.pull ? 28 : d.r, '#7fe8f8', 350)
      break
    }
    case 'stars': for (const a of d.a) starFx(d.x, d.y, a); break
    case 'relay': {
      chainUI.relay = { n: 1 + d.n / 2, members: d.members }
      const label = t('relay', chainUI.relay)
      $('relayLbl').textContent = label
      A.sfx.relay(d.n)
      const p = pls.get(d.p)
      if (p) addText(p.dx, p.dy, 34, label, '#7fe8c8', 15, 1100)
      break
    }
    case 'chainEnd': {
      chainUI.endAt = animNow + 900
      if (d.n >= 10) addText(local.x, local.y, 60, '+' + d.pts, '#ffd54a', 20, 1300, true)
      break
    }
    case 'hurt': {
      sparkBurst(d.x, d.y, 8, ['#ffffff', '#ff6b8a'], 1.2)
      if (d.p === myId) { A.sfx.hurt(); freezeUntil = performance.now() + 70; shake = 4; shakeUntil = animNow + 220; vignetteHurt(); local.stunUntil = animNow + 350; local.knock = true }
      else A.sample('hurt', { vol: 0.35 })
      break
    }
    case 'down': if (d.p === myId) { A.sfx.down(); addText(local.x, local.y, 40, t('down'), '#ff6b8a', 18, 1400) } break
    case 'revive': { const p = pls.get(d.p); if (p) { ringFx(p.dx, p.dy, 4, 40, '#7fe8c8', 500); addText(p.dx, p.dy, 40, t('revived'), '#7fe8c8', 15, 1100) } A.sfx.revive(); break }
    case 'fever': A.sfx.fever(); banner(t('fever')); break
    case 'land': A.sfx.land(); ringFx(d.x, d.y, 6, d.r + 10, '#ffab4c', 420); dustFx(d.x, d.y, 14); break
    case 'fire': A.sfx.fire(); ringFx(d.x, d.y, 4, d.r + 8, '#ff5a4e', 420); sparkBurst(d.x, d.y, 18, ['#ff5a4e', '#ffab4c', '#ffd54a'], 1.4); break
    case 'dash': A.sfx.land(); dustFx(d.x, d.y, 20); break
    case 'summon': A.sfx.poof(); ringFx(d.x, d.y, 20, 110, '#b98aff', 600); break
    case 'bhit': { const b = [...ents.values()].find((e) => e.type === 'boss'); if (b) { b.flashUntil = animNow + 90; b.shakeUntil = animNow + 120 } A.sfx.bossHit(); break }
    case 'bossDown': {
      freezeUntil = performance.now() + 320
      A.sfx.bossDown()
      for (let i = 0; i < 10; i++) setTimeout(() => fireworkFx(d.x + (Math.random() - 0.5) * 120, d.y + (Math.random() - 0.5) * 80, 1.6), 300 + i * 110)
      break
    }
    case 'wave': {
      A.sfx.wave()
      chainUI.n = 0; chainUI.relay = null; chainUI.endAt = 0
      popQueue.length = 0; show('chainbox', false); $('relayLbl').textContent = ''
      banner(d.w >= 5 ? t('bossIncoming') : t('wave', { w: d.w }))
      if (d.w === 1) hintUntil = animNow + 16000
      break
    }
    case 'clear': {
      A.sfx.clear(); banner(d.full ? t('fullCombo') : t('waveClear', { w: d.w }))
      if (d.w === 1 && !onboard.wave) { onboard.wave = true; analytics.logOnboardingFunnelStep(5, 'Cleared night 1') }
      if (roundFunnel) analytics.logFunnelStep('Round', roundFunnel, 1 + d.w, 'Cleared night ' + d.w)
      break
    }
    case 'result': break
  }
}

// ---------------- entities ----------------
const ents = new Map()   // enemies by id
const dying = []
const pls = new Map()    // players by id
function syncEnemies(s) {
  const en = s.en || {}
  for (const [id, v] of Object.entries(en)) {
    let e = ents.get(id)
    const type = id[0] === 'k' ? 'kasa' : id[0] === 'B' ? 'boss' : 'lantern'
    if (!e) {
      e = { id, type, x: v[0], y: v[1], fx: v[0], fy: v[1], tx: v[0], ty: v[1], hopT: -1e9, born: animNow, hp: v[2] || 1, max: v[2] || 1, face: Math.PI / 2, flashUntil: 0, shakeUntil: 0, freezeUntil: 0, seed: Math.random() * 10 }
      ents.set(id, e)
      if (type !== 'boss') dustFx(v[0], v[1], 4, '#d9c2ff')
    }
    if (v[0] !== e.tx || v[1] !== e.ty) {
      e.fx = e.x; e.fy = e.y; e.tx = v[0]; e.ty = v[1]; e.hopT = animNow
      const dx = e.tx - e.fx, dy = e.ty - e.fy
      if (dx * dx + dy * dy > 1) e.face = Math.atan2(dy, dx)
    }
    if (v[2] !== undefined) { if (v[2] < e.hp) { e.flashUntil = animNow + 90 } e.hp = v[2]; e.max = Math.max(e.max, v[2]) }
  }
  for (const [id, e] of ents) if (!(id in en)) { ents.delete(id); dying.push({ ...e, dieT: animNow }) }
}
function markDying() {}

function syncPlayers(s) {
  const pl = s.pl || {}
  for (const [id, v] of Object.entries(pl)) {
    let p = pls.get(id)
    if (!p) { p = { id, dx: v.x, dy: v.y, x: v.x, y: v.y, f: v.f || 0, slamT: -1e9, hp: v.hp }; pls.set(id, p) }
    p.x = v.x; p.y = v.y; p.f = v.f; p.dn = v.dn; p.rv = v.rv; p.ch = v.ch; p.hp = v.hp; p.mx = v.mx; p.sk = v.sk || {}; p.inv = v.inv
    if (id === myId) {
      // server wins on knockback and big corrections
      const ddx = v.x - local.x, ddy = v.y - local.y
      if (local.knock || ddx * ddx + ddy * ddy > 70 * 70 || v.dn) { local.x = v.x; local.y = v.y; local.knock = false }
    }
  }
  for (const id of [...pls.keys()]) if (!(id in pl)) pls.delete(id)
}
function slotOf(id) { return (st && st.seats && st.seats[id] && st.seats[id].s) || 0 }
function seatName(id) { return (st && st.seats && st.seats[id] && st.seats[id].n) || '' }

// ---------------- local player ----------------
const local = { x: 380, y: 250, f: Math.PI / 2, charging: false, chargeStart: 0, lastSend: 0, stunUntil: 0, slamT: -1e9, needsSpawn: true, knock: false, serverR: 0 }
const keys = new Set()
let mouseDown = false, touchSlam = false, padSlam = false
const stick = { x: 0, y: 0 }
const isTouch = matchMedia('(pointer: coarse)').matches
addEventListener('keydown', (e) => {
  A.unlock()
  if (e.repeat) return
  keys.add(e.code)
  if (e.code === 'Escape') openMenu()
  if (e.code === 'KeyM') toggleMute()
  if (e.code === 'KeyQ') camRot.target -= Math.PI / 4
  if (e.code === 'KeyE') camRot.target += Math.PI / 4
  if (screen === 'pick' && ['Digit1', 'Digit2', 'Digit3'].includes(e.code)) choosePick(+e.code.slice(5) - 1)
  if (screen === 'pick' && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) { pickSel = (pickSel + (e.code === 'ArrowLeft' ? 2 : 1)) % 3; renderPicks() }
  if (screen === 'pick' && e.code === 'Enter') choosePick(pickSel)
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code) && screen !== 'title') e.preventDefault()
})
addEventListener('keyup', (e) => keys.delete(e.code))
addEventListener('blur', () => { keys.clear(); mouseDown = false; touchSlam = false; if (local.charging) cancelCharge() })
document.addEventListener('visibilitychange', () => { if (document.hidden) { keys.clear(); mouseDown = false; touchSlam = false; if (local.charging) cancelCharge() } })
fc.style.pointerEvents = 'none'
wc.addEventListener('pointerdown', (e) => { A.unlock(); if (e.pointerType === 'mouse' && e.button === 0) mouseDown = true })
addEventListener('pointerup', (e) => { if (e.pointerType === 'mouse') mouseDown = false })
wc.addEventListener('contextmenu', (e) => e.preventDefault())
// touch stick + button
{
  const base = $('stickBase'), knob = $('stickKnob')
  let sid = null
  base.addEventListener('pointerdown', (e) => { sid = e.pointerId; base.setPointerCapture(sid); moveStick(e) })
  base.addEventListener('pointermove', (e) => { if (e.pointerId === sid) moveStick(e) })
  const end = (e) => { if (e.pointerId === sid) { sid = null; stick.x = stick.y = 0; knob.style.transform = '' } }
  base.addEventListener('pointerup', end); base.addEventListener('pointercancel', end)
  function moveStick(e) {
    const r = base.getBoundingClientRect()
    let x = (e.clientX - r.left - r.width / 2) / (r.width / 2), y = (e.clientY - r.top - r.height / 2) / (r.height / 2)
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l }
    stick.x = x; stick.y = y
    knob.style.transform = `translate(${x * 40}px, ${y * 40}px)`
  }
  const sb = $('slamBtn')
  sb.addEventListener('pointerdown', (e) => { A.unlock(); touchSlam = true; sb.classList.add('on'); sb.setPointerCapture(e.pointerId) })
  const up = () => { touchSlam = false; sb.classList.remove('on') }
  sb.addEventListener('pointerup', up); sb.addEventListener('pointercancel', up)
}
let padPrev = []
function pollPad() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : []
  const gp = pads && [...pads].find((p) => p)
  if (!gp) { padSlam = false; return { x: 0, y: 0 } }
  const b = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed)
  const pressed = (i) => b(i) && !padPrev[i]
  padSlam = b(0) || b(7) || b(2)
  if (pressed(4)) camRot.target -= Math.PI / 4
  if (pressed(5)) camRot.target += Math.PI / 4
  if (pressed(9)) openMenu()
  if (screen === 'pick') {
    if (pressed(14) || (gp.axes[0] < -0.6 && !(padPrev.ax < -0.6))) { pickSel = (pickSel + 2) % 3; renderPicks() }
    if (pressed(15) || (gp.axes[0] > 0.6 && !(padPrev.ax > 0.6))) { pickSel = (pickSel + 1) % 3; renderPicks() }
    if (pressed(0)) choosePick(pickSel)
  }
  if (screen === 'lobby' && pressed(0)) $('readyBtn').click()
  if (screen === 'results' && pressed(0)) $('againBtn').click()
  if (screen === 'title' && pressed(0) && !$('playBtn').disabled) $('playBtn').click()
  padPrev = gp.buttons.map((x) => x.pressed); padPrev.ax = gp.axes[0]
  let x = gp.axes[0] || 0, y = gp.axes[1] || 0
  if (Math.hypot(x, y) < 0.18) { x = 0; y = 0 }
  return { x, y }
}

function myP() { return st && st.pl && st.pl[myId] }
function slamHeld() { return keys.has('Space') || keys.has('KeyJ') || keys.has('KeyK') || mouseDown || touchSlam || padSlam }

function slamRadius(p, charge, just) {
  let r = 34 + 64 * charge
  r *= 1 + 0.15 * ((p && p.sk && p.sk.r_slam) || 0)
  if (just) r *= 1.3
  return r
}
function chargeNow() { return Math.min(1, Math.max(0, (A.heardNow() - local.chargeStart) / 500)) }

function nearestBeat(now) { const k = Math.round((now - st.t0) / BEAT); return st.t0 + k * BEAT }

function cancelCharge() {
  local.charging = false
  room?.send({ type: 'cancel' })
}

function releaseSlam() {
  if (!local.charging) return
  local.charging = false
  const now = A.heardNow()
  const charge = chargeNow()
  const just = now - local.chargeStart >= JUST_CHARGE && Math.abs(now - nearestBeat(now)) <= JUST_WINDOW
  const p = myP()
  if (!p || p.dn || !room || now < st.t0 || charge < 0.16) { cancelCharge(); return }
  room.send({ type: 'slam', c: Math.round(charge * 100) / 100, j: just })
  local.slamT = animNow
  const r = slamRadius(p, charge, just)
  slamFx(local.x, local.y, r, just, slotOf(myId), true)
  A.sfx.slam(just, charge)
  addText(local.x, local.y, 44, just ? t('just') : t('good'), just ? '#ffd54a' : '#fff3df', just ? 22 : 15, 700, just)
  // hit-stop: the first ghost touched stops for a moment
  let best = null, bd = Infinity
  for (const e of ents.values()) { const d = (e.x - local.x) ** 2 + (e.y - local.y) ** 2; if (d < (r + 9) ** 2 && d < bd) { bd = d; best = e } }
  if (best) { best.freezeUntil = animNow + 80; best.flashUntil = animNow + 80; sparkBurst(best.x, best.y, 6, ['#ffffff', '#ffd54a'], 1, 10) }
  if (!onboard.slam) { onboard.slam = true; analytics.logOnboardingFunnelStep(3, 'First slam') }
  if (just && !onboard.just) { onboard.just = true; analytics.logOnboardingFunnelStep(4, 'First JUST') }
}

function updateLocal(dt) {
  if (!st || st.ph !== 'play' || screen !== 'play' || spectator || !room) return
  const p = myP()
  if (!p) return
  const pad = padMove
  let mx = 0, my = 0
  if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1
  if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1
  if (keys.has('KeyW') || keys.has('ArrowUp')) my -= 1
  if (keys.has('KeyS') || keys.has('ArrowDown')) my += 1
  mx += pad.x + stick.x; my += pad.y + stick.y
  const l = Math.hypot(mx, my)
  if (l > 1) { mx /= l; my /= l }
  const menuOpen = !$('menu').classList.contains('hidden')
  if (menuOpen) { mx = my = 0 }
  // slam input
  const held = slamHeld() && !menuOpen
  const canCharge = !p.dn && animNow > local.stunUntil && !menuOpen
  const pressed = held && !local.slamHeld
  local.slamHeld = held
  if (local.charging && !canCharge) cancelCharge()
  if (pressed && canCharge && animNow - local.slamT >= 220) {
    local.charging = true; local.chargeStart = A.heardNow()
    room.send({ type: 'charge' })
    A.sfx.charge()
  }
  if (!held && local.charging) releaseSlam()
  // move in camera space
  if (!p.dn && animNow > local.stunUntil && (mx || my)) {
    const c = Math.cos(-camRot.a), s = Math.sin(-camRot.a)
    const wx = (mx * c - my * s), wy = (mx * s + my * c) / 1
    const sp = 150 * (local.charging ? 0.5 : 1)
    local.x = Math.min(ARENA.w - 8, Math.max(8, local.x + wx * sp * dt))
    local.y = Math.min(ARENA.h - 8, Math.max(8, local.y + wy * sp * dt))
    local.f = Math.atan2(wy, wx)
    local.walk += dt * 10
  }
  if (performance.now() - local.lastSend > 50) {
    local.lastSend = performance.now()
    room.send({ type: 'pos', x: Math.round(local.x), y: Math.round(local.y), f: Math.round(local.f * 100) / 100 }, { lossy: true })
  }
}
local.walk = 0

// ---------------- effects ----------------
const parts = [], rings = [], texts = []
let animNow = 0, freezeUntil = 0, shake = 0, shakeUntil = 0, hintUntil = 0
// keep shallow models facing the camera: turn at most `lim` toward their heading
function faceRot(rot, lim) {
  let r = ((rot + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI
  if (r > Math.PI / 2) r = Math.PI - r
  else if (r < -Math.PI / 2) r = -Math.PI - r
  return Math.max(-lim, Math.min(lim, r))
}
function rnd(a, b) { return a + Math.random() * (b - a) }
function sparkBurst(x, y, n, cols, sp = 1, z = 8) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = rnd(40, 140) * sp
    parts.push({ x, y, z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rnd(20, 90) * sp, g: 220, life: rnd(260, 520), t: 0, c: cols[i % cols.length], s: Math.random() < 0.3 ? 2 : 1, k: 'spark' })
  }
}
function fireworkFx(x, y, big = 1) {
  const col = FIRE[Math.floor(Math.random() * FIRE.length)], col2 = FIRE[Math.floor(Math.random() * FIRE.length)]
  const n = Math.round(16 * big)
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2 + Math.random() * 0.2, v = rnd(70, 110) * big
    parts.push({ x, y, z: 14, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rnd(30, 80), g: 120, life: rnd(420, 700), t: 0, c: i % 3 ? col : col2, s: 2, k: 'star', trail: true })
  }
  rings.push({ x, y, r0: 4, r1: 30 * big, t: 0, life: 300, c: col, w: 2 })
  parts.push({ x, y, z: 14, vx: 0, vy: 0, vz: 0, g: 0, life: 110, t: 0, c: '#fff8e8', s: 5 * big, k: 'flash' })
  if (lights.length < 10) lights.push({ x, y, r: 34 * big, c: col, life: 220, t: 0 })
}
function coinFx(x, y) {
  parts.push({ x, y, z: 10, vx: rnd(-30, 30), vy: rnd(-30, 30), vz: rnd(90, 140), g: 320, life: 700, t: 0, c: '#ffd54a', s: 3, k: 'coin', bounce: 1 })
}
function dustFx(x, y, n, col = '#cdbbe6') {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = rnd(20, 70)
    parts.push({ x, y, z: 2, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rnd(5, 30), g: 40, life: rnd(300, 600), t: 0, c: col, s: rnd(2, 4), k: 'smoke' })
  }
}
function ringFx(x, y, r0, r1, c, life, w = 2) { rings.push({ x, y, r0, r1, t: 0, life, c, w }) }
function slamFx(x, y, r, just, slot, mine) {
  ringFx(x, y, 6, r, just ? '#ffd54a' : '#fff3df', 260, just ? 3 : 2)
  if (just) ringFx(x, y, 4, r * 0.7, SLOT_CSS[slot], 340, 2)
  dustFx(x, y, just ? 18 : 10)
  for (let i = 0; i < (just ? 14 : 8); i++) {
    const a = Math.random() * Math.PI * 2, v = rnd(50, 120)
    parts.push({ x, y, z: 2, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rnd(60, 120), g: 340, life: 520, t: 0, c: i % 2 ? '#8d8794' : '#6f6a78', s: 2, k: 'chunk' })
  }
  parts.push({ x, y, z: 4, vx: 0, vy: 0, vz: 0, g: 0, life: 90, t: 0, c: '#fff8e8', s: just ? 14 : 9, k: 'flash' })
  lights.push({ x, y, r: r * 0.8, c: just ? '#ffd54a' : '#ffb070', life: 200, t: 0 })
  if (!mine) A.sample('slam', { vol: 0.35 })
}
function starFx(x, y, a) {
  for (let i = 0; i < 6; i++) parts.push({ x, y, z: 10, vx: Math.cos(a) * (220 + i * 10), vy: Math.sin(a) * (220 + i * 10), vz: 10, g: 0, life: 360 - i * 30, t: 0, c: i ? '#ffd54a' : '#ffffff', s: 3 - (i > 2), k: 'star' })
}
const lights = []
function addText(x, y, z, s, c, size, life, big = false) { texts.push({ x, y, z, s, c, size, life, t: 0, big }) }
function vignetteHurt() { const v = $('vignette'); v.classList.add('hurt'); setTimeout(() => v.classList.remove('hurt'), 260) }

const chainUI = { n: 0, endAt: 0, relay: null }
function triggerPops(nowHeard) {
  while (popQueue.length && popQueue[0].at <= nowHeard) {
    const q = popQueue.shift()
    const L = q.e.length
    let i = 0
    for (const [x, y, type, pts] of q.e) {
      fireworkFx(x, y, type ? 1.3 : 1)
      if (Math.random() < 0.6) coinFx(x, y)
      if (i < 6) addText(x, y, 26, '+' + pts, '#fff3df', 11, 650)
      i++
    }
    chainUI.n = q.n; chainUI.endAt = 0
    const at = A.audioAt(q.at) + A.outLatency() / 1000
    A.sfx.pop(Math.max(A.ac.currentTime, at), L >= 4)
    A.sfx.chainNote(q.n, Math.max(A.ac.currentTime, at))
    if (L >= 2) A.sfx.coin(Math.max(A.ac.currentTime, at + 0.03))
    const cb = $('chainbox'); cb.classList.remove('hidden'); cb.classList.remove('bump'); void cb.offsetWidth; cb.classList.add('bump')
    $('chainNum').textContent = q.n
    $('chainNum').style.color = q.n >= 40 ? '#ff4f9a' : q.n >= 20 ? '#7fe8c8' : ''
  }
}

// ---------------- camera ----------------
const cam = { x: 380, y: 250 }
const camRot = { a: 0, target: 0 }
function view() {
  const c = Math.cos(camRot.a), s = Math.sin(camRot.a)
  let sx = 0, sy = 0
  if (animNow < shakeUntil) { const k = (shakeUntil - animNow) / 220; sx = (Math.random() - 0.5) * shake * 2 * k; sy = (Math.random() - 0.5) * shake * 2 * k }
  return { c, s, ox: W / 2 + sx, oy: H * 0.5 + sy }
}
let V = view()
function proj(x, y, z = 0) {
  const dx = x - cam.x, dy = y - cam.y
  return [V.ox + dx * V.c - dy * V.s, V.oy + (dx * V.s + dy * V.c) * TILT - z]
}

// ---------------- props ----------------
const PROPS = []
{
  const P_ = (name, x, y, f, scale) => PROPS.push({ name, x, y, f, scale })
  const down = Math.PI / 2, up = -Math.PI / 2
  const R = ARENA.w, B = ARENA.h
  P_('torii', R / 2, -78, down, 2.6)
  P_('stall_red', 110, -64, down, 1.9); P_('stall_blue', 250, -64, down, 1.9); P_('stall_blue', R - 250, -64, down, 1.9); P_('stall_red', R - 110, -64, down, 1.9)
  P_('stall_blue', 130, B + 70, up, 1.9); P_('stall_red', 290, B + 70, up, 1.9); P_('stall_red', R - 290, B + 70, up, 1.9); P_('stall_blue', R - 130, B + 70, up, 1.9)
  for (const y of [70, B / 2, B - 70]) { P_('toro', -48, y, 0, 1.7); P_('toro', R + 48, y, Math.PI, 1.7) }
  for (const y of [160, B - 160]) { P_('nobori', -44, y, 0, 1.6); P_('nobori', R + 44, y, Math.PI, 1.6) }
  P_('tree', -100, -80, 0, 2.2); P_('tree', R + 100, -80, 1, 2.2); P_('tree', -100, B + 80, 2, 2.2); P_('tree', R + 100, B + 80, 3, 2.2)
  P_('tree', -130, B / 2 - 40, 4, 2); P_('tree', R + 130, B / 2 + 40, 5, 2)
  P_('barrel', 180, -40, 0, 1.4); P_('barrel', R - 180, -36, 1, 1.4); P_('barrel', R / 2, B + 52, 0, 1.4)
}
const LAMPS = []
for (const p of PROPS) {
  if (p.name === 'toro') LAMPS.push({ x: p.x, y: p.y, z: 26, r: 60, c: '#ffbe5c' })
  if (p.name.startsWith('stall')) for (const o of [-16, 0, 16]) LAMPS.push({ x: p.x + o, y: p.y + (p.f > 0 ? 14 : -14), z: 30, r: 38, c: '#ff7a4e' })
}

// ---------------- frame ----------------
let lastT = performance.now()
function frame(nowMs) {
  requestAnimationFrame(frame)
  let dt = Math.min(0.05, (nowMs - lastT) / 1000)
  lastT = nowMs
  const frozen = nowMs < freezeUntil
  if (frozen) dt = 0
  animNow += dt * 1000
  titleT += dt
  padMove = pollPad()
  if (room) A.syncClock(room.serverNow())
  A.pump()
  if (screen === 'title' && loaded) A.setMusic('title')
  if (!st || !(st.ph === 'play' || st.ph === 'pick' || (st.ph === 'result' && screen === 'results'))) {
    if (screen === 'title' || !st || st.ph === 'lobby') { drawIdle(); return }
  }
  updateLocal(dt)
  const heard = A.heardNow()
  for (let i = 0; i < remoteSlams.length;) {
    const d = remoteSlams[i]
    if (heard < d.at) { i++; continue }
    remoteSlams.splice(i, 1)
    const p = pls.get(d.p)
    if (p) p.slamT = animNow
    slamFx(d.x, d.y, d.r, !!d.j, slotOf(d.p), !!d.j)
  }
  triggerPops(heard)
  updateMusicIntensity()
  // camera
  let fx = local.x, fy = local.y
  if (spectator || !myP()) {
    let n = 0, sx = 0, sy = 0
    for (const p of pls.values()) { sx += p.dx; sy += p.dy; n++ }
    if (n) { fx = sx / n; fy = sy / n } else { fx = ARENA.w / 2; fy = ARENA.h / 2 }
  }
  // lean toward the player but keep the plaza and its stalls in view
  fx = ARENA.w / 2 + (fx - ARENA.w / 2) * 0.45; fy = ARENA.h / 2 + (fy - ARENA.h / 2) * 0.4
  cam.x += (fx - cam.x) * Math.min(1, dt * 4)
  cam.y += (fy - cam.y) * Math.min(1, dt * 4)
  camRot.a += (camRot.target - camRot.a) * Math.min(1, dt * 7)
  V = view()
  // interpolate others
  for (const p of pls.values()) {
    if (p.id === myId && !spectator) { p.dx = local.x; p.dy = local.y; continue }
    p.dx += (p.x - p.dx) * Math.min(1, dt * 12); p.dy += (p.y - p.dy) * Math.min(1, dt * 12)
  }
  for (const e of ents.values()) {
    if (animNow < e.freezeUntil) continue
    const k = Math.min(1, (animNow - e.hopT) / 220)
    const q = 1 - (1 - k) * (1 - k)
    e.x = e.fx + (e.tx - e.fx) * q; e.y = e.fy + (e.ty - e.fy) * q
    e.hopK = k
  }
  stepFx(dt)
  drawWorld(heard)
  drawFx(heard)
  updateHud(heard)
}

function stepFx(dt) {
  const ms = dt * 1000
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]
    p.t += ms
    if (p.t >= p.life) { parts.splice(i, 1); continue }
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.vz -= p.g * dt
    if (p.k === 'smoke') { p.vx *= 0.92; p.vy *= 0.92 }
    if (p.k === 'star') { p.vx *= 0.96; p.vy *= 0.96 }
    if (p.z < 0) { if (p.bounce) { p.z = 0; p.vz = -p.vz * 0.45; p.vx *= 0.6; p.vy *= 0.6 } else { p.z = 0; p.vz = 0; p.vx *= 0.8; p.vy *= 0.8 } }
  }
  for (let i = rings.length - 1; i >= 0; i--) { rings[i].t += ms; if (rings[i].t >= rings[i].life) rings.splice(i, 1) }
  for (let i = texts.length - 1; i >= 0; i--) { texts[i].t += ms; if (texts[i].t >= texts[i].life) texts.splice(i, 1) }
  for (let i = lights.length - 1; i >= 0; i--) { lights[i].t += ms; if (lights[i].t >= lights[i].life) lights.splice(i, 1) }
  for (let i = dying.length - 1; i >= 0; i--) if (animNow - dying[i].dieT > 160) dying.splice(i, 1)
  if (parts.length > 1400) parts.splice(0, parts.length - 1400)
}

function beatPhase(heard) { if (!st || !st.t0) return 0; const x = (heard - st.t0) / BEAT; return x - Math.floor(x) }

function drawWorld(heard) {
  const g = wg
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.fillStyle = '#1d1230'
  g.fillRect(0, 0, W, H)
  const a = V.c, b = V.s * TILT, c = -V.s, d = V.c * TILT
  const e = V.ox - (a * cam.x + c * cam.y), f = V.oy - (b * cam.x + d * cam.y)
  g.setTransform(a, b, c, d, e, f)
  // outer gravel and plaza
  g.fillStyle = '#2b1f3d'; g.fillRect(-400, -400, ARENA.w + 800, ARENA.h + 800)
  if (groundPat) { g.fillStyle = groundPat; g.fillRect(-140, -130, ARENA.w + 280, ARENA.h + 260) }
  g.strokeStyle = 'rgba(30,16,44,.6)'; g.lineWidth = 6; g.strokeRect(-140, -130, ARENA.w + 280, ARENA.h + 260)
  // play-field edge: a rope of light
  g.strokeStyle = 'rgba(255,190,110,.18)'; g.lineWidth = 2; g.setLineDash([6, 6]); g.strokeRect(0, 0, ARENA.w, ARENA.h); g.setLineDash([])
  // telegraphs on the ground
  const sn = serverNow()
  if (st.mk) for (const m of Object.values(st.mk)) drawMark(g, m, sn)
  // slam charge rings
  g.setTransform(1, 0, 0, 1, 0, 0)
  const ph = beatPhase(heard)
  // shadows
  g.fillStyle = 'rgba(15,6,30,.45)'
  const shadow = (x, y, r) => { const [sx, sy] = proj(x, y); g.beginPath(); g.ellipse(sx, sy, r, r * TILT, 0, 0, Math.PI * 2); g.fill() }
  for (const e2 of ents.values()) shadow(e2.x, e2.y, e2.type === 'boss' ? 40 : e2.type === 'kasa' ? 14 : 10)
  for (const p of pls.values()) shadow(p.dx, p.dy, 12)
  for (const pr of PROPS) if (pr.name === 'tree' || pr.name === 'toro') shadow(pr.x, pr.y, pr.name === 'tree' ? 26 : 12)
  // feet beat pulse & charge rings
  for (const p of pls.values()) {
    const [sx, sy] = proj(p.dx, p.dy)
    const slot = slotOf(p.id)
    g.strokeStyle = SLOT_CSS[slot]; g.globalAlpha = 0.55; g.lineWidth = 1
    g.beginPath(); g.ellipse(sx, sy, 12 + (1 - ph) * 3, (12 + (1 - ph) * 3) * TILT, 0, 0, Math.PI * 2); g.stroke(); g.globalAlpha = 1
    const charging = p.id === myId && !spectator ? local.charging : p.ch
    if (charging) {
      const mine = p.id === myId && !spectator
      const target = st.pl[p.id].ch
      const ch = mine ? chargeNow() : target > 1 ? Math.max(0.2, 1 - (target - heard) / BEAT) : 0.7
      const r = slamRadius(st.pl[p.id], ch, false)
      g.strokeStyle = mine ? '#fff3df' : SLOT_CSS[slot]; g.lineWidth = 1; g.setLineDash([3, 3])
      g.beginPath(); g.ellipse(sx, sy, r, r * TILT, 0, 0, Math.PI * 2); g.stroke(); g.setLineDash([])
      if (mine || target > 1) {
        // approach ring: meets yours exactly on the beat
        const toBeat = mine ? 1 - ph : Math.max(0, (target - heard) / BEAT)
        const ar = r * 1.3 + toBeat * 46
        const near = mine ? ch >= JUST_CHARGE / BEAT && (ph > 0.85 || ph < 0.15) : toBeat < 0.15
        g.strokeStyle = near ? '#ffd54a' : 'rgba(255,213,74,.6)'; g.lineWidth = near ? 2 : 1
        g.beginPath(); g.ellipse(sx, sy, ar, ar * TILT, 0, 0, Math.PI * 2); g.stroke()
        g.strokeStyle = 'rgba(255,213,74,.9)'; g.lineWidth = 1
        g.beginPath(); g.ellipse(sx, sy, r * 1.3, r * 1.3 * TILT, 0, 0, Math.PI * 2); g.stroke()
      }
    }
    if (p.dn) {
      g.strokeStyle = '#7fe8c8'; g.lineWidth = 2
      g.beginPath(); g.ellipse(sx, sy, 20, 20 * TILT, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (p.rv || 0)); g.stroke()
    }
  }
  // rings on the ground
  for (const r of rings) {
    const k = r.t / r.life, q = 1 - (1 - k) ** 3
    const rad = r.r0 + (r.r1 - r.r0) * q
    const [sx, sy] = proj(r.x, r.y)
    g.globalAlpha = 1 - k; g.strokeStyle = r.c; g.lineWidth = r.w
    g.beginPath(); g.ellipse(sx, sy, rad, rad * TILT, 0, 0, Math.PI * 2); g.stroke()
  }
  g.globalAlpha = 1
  // objects sorted by depth
  const list = []
  for (const pr of PROPS) { const [sx, sy] = proj(pr.x, pr.y); if (sx > -140 && sx < W + 140 && sy > -60 && sy < H + 160) list.push({ sy, sx, o: pr, k: 'prop' }) }
  for (const e2 of ents.values()) { const [sx, sy] = proj(e2.x, e2.y); list.push({ sy, sx, o: e2, k: 'en' }) }
  for (const e2 of dying) { const [sx, sy] = proj(e2.x, e2.y); list.push({ sy, sx, o: e2, k: 'die' }) }
  for (const p of pls.values()) { const [sx, sy] = proj(p.dx, p.dy); list.push({ sy, sx, o: p, k: 'pl' }) }
  list.sort((u, v) => u.sy - v.sy)
  const ψ = camRot.a
  const pulse = 1 + 0.05 * Math.max(0, 1 - ph * 4)
  for (const it of list) {
    const o = it.o
    if (it.k === 'prop') drawStack(g, o.name, it.sx, it.sy, o.f + ψ - Math.PI / 2, o.scale)
    else if (it.k === 'en' || it.k === 'die') {
      const sc = o.type === 'boss' ? 2.4 : o.type === 'kasa' ? 1.2 : 1.15
      const hopK = o.hopK === undefined ? 1 : o.hopK
      let lift = o.type === 'boss' ? 6 + Math.sin(animNow / 300) * 3 : o.type === 'lantern' ? 3 + Math.sin(animNow / 240 + o.seed) * 1.5 : 0
      lift += Math.sin(Math.min(1, hopK) * Math.PI) * (o.type === 'kasa' ? 9 : 4)
      let spacing = o.type === 'boss' ? 1 : pulse
      if (hopK >= 1 && animNow - o.hopT < 320) spacing *= 1 - 0.18 * Math.sin((animNow - o.hopT - 220) / 100 * Math.PI) * (animNow - o.hopT > 220 ? 1 : 0)
      if (o.type === 'kasa' && hopK < 1) spacing *= 1.15
      const spawnK = Math.min(1, (animNow - o.born) / 300)
      let sx = it.sx
      if (animNow < o.shakeUntil || animNow < o.freezeUntil) sx += (Math.random() - 0.5) * 2
      const face = o.type === 'boss' ? Math.PI / 2 - ψ : o.face
      const rot = o.type === 'boss' ? 0 : faceRot(face + ψ - Math.PI / 2, 0.7)
      const white = it.k === 'die' || animNow < o.flashUntil
      drawStack(g, white ? o.type + '_w' : o.type, sx, it.sy, rot, sc * (0.4 + 0.6 * spawnK), spacing * spawnK, lift, it.k === 'die' ? 1 - (animNow - o.dieT) / 160 : 1)
    } else if (it.k === 'pl') {
      const slot = slotOf(o.id)
      const mine = o.id === myId && !spectator
      const name = slot ? 'player' + slot : 'player'
      const f = mine ? local.f : (o.f || 0)
      let spacing = 1, lift = 0
      const charging = mine ? local.charging : o.ch
      if (charging) { spacing = 0.8 - (mine ? chargeNow() * 0.08 : 0.05); }
      const ts = animNow - (mine ? local.slamT : o.slamT)
      if (ts < 70) { spacing = 1.25; lift = ts / 70 * 8 }
      else if (ts < 160) { spacing = 0.72; lift = 0 }
      else if (ts < 320) { spacing = 0.72 + (ts - 160) / 160 * 0.28 }
      if (o.dn) spacing = 0.45
      const blink = o.inv && o.inv > serverNow() && !o.dn && Math.floor(animNow / 90) % 2 === 0
      const walkBob = mine && (keys.size || stick.x || stick.y) ? Math.abs(Math.sin(local.walk)) * 1.5 : 0
      drawStack(g, name, it.sx, it.sy, faceRot(f + ψ - Math.PI / 2, 0.55), 1.3, spacing, lift + walkBob, blink ? 0.45 : 1)
    }
  }
  // particles
  for (const p of parts) {
    const [sx, sy] = proj(p.x, p.y, p.z)
    const k = p.t / p.life
    if (p.k === 'flash') {
      g.globalAlpha = 1 - k; g.fillStyle = p.c
      g.beginPath(); g.arc(sx, sy, p.s * (0.6 + k), 0, Math.PI * 2); g.fill()
    } else if (p.k === 'smoke') {
      g.globalAlpha = 0.55 * (1 - k); g.fillStyle = p.c
      g.fillRect(sx - p.s / 2, sy - p.s / 2, p.s, p.s)
    } else if (p.k === 'coin') {
      g.globalAlpha = 1 - Math.max(0, k - 0.7) / 0.3
      const w = Math.max(1, Math.abs(Math.cos(p.t / 60)) * 3)
      g.fillStyle = '#ffd54a'; g.fillRect(sx - w / 2, sy - 2, w, 4)
      g.fillStyle = '#fff6c0'; g.fillRect(sx - w / 2, sy - 2, Math.max(1, w / 2), 1)
    } else {
      g.globalAlpha = 1 - k * k; g.fillStyle = p.c
      g.fillRect(Math.round(sx), Math.round(sy), p.s, p.s)
      if (p.trail) { g.globalAlpha *= 0.5; const [tx, ty] = proj(p.x - p.vx * 0.04, p.y - p.vy * 0.04, p.z - p.vz * 0.04); g.fillRect(Math.round(tx), Math.round(ty), 1, 1) }
    }
  }
  g.globalAlpha = 1
  // dusk tint + lights
  const fever = st.fv && st.fv.u > sn
  g.globalCompositeOperation = 'multiply'
  const grad = g.createLinearGradient(0, 0, 0, H)
  grad.addColorStop(0, fever ? '#d08ac8' : '#a58ad0'); grad.addColorStop(1, fever ? '#f5c0d8' : '#e6d0ec')
  g.fillStyle = grad; g.fillRect(0, 0, W, H)
  g.globalCompositeOperation = 'lighter'
  const lampPulse = 0.85 + 0.15 * Math.max(0, 1 - ph * 3)
  for (const L of LAMPS) glow(g, L.x, L.y, L.z, L.r * 1.3, L.c, 0.4 * lampPulse)
  for (const e2 of ents.values()) if (e2.type === 'lantern') glow(g, e2.x, e2.y, 10, 20, '#ff9a6a', 0.2)
    else if (e2.type === 'boss') glow(g, e2.x, e2.y, 40, 110, '#ff7a3a', 0.35)
  for (const p of pls.values()) glow(g, p.dx, p.dy, 14, 26, '#ffe2b0', 0.14)
  for (const L of lights) glow(g, L.x, L.y, 10, L.r, L.c, 0.22 * (1 - L.t / L.life))
  g.globalCompositeOperation = 'source-over'
}

function glow(g, x, y, z, r, c, a) {
  const [sx, sy] = proj(x, y, z)
  if (sx < -r || sx > W + r || sy < -r || sy > H + r) return
  const gr = g.createRadialGradient(sx, sy, 0, sx, sy, r)
  gr.addColorStop(0, hexA(c, a)); gr.addColorStop(1, hexA(c, 0))
  g.fillStyle = gr; g.fillRect(sx - r, sy - r, r * 2, r * 2)
}
function hexA(h, a) { const n = parseInt(h.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})` }

function drawMark(g, m, sn) {
  const left = m.at - sn
  const urg = Math.max(0, Math.min(1, 1 - left / (BEAT * 4)))
  g.fillStyle = `rgba(255,70,80,${0.12 + 0.25 * urg})`
  g.strokeStyle = `rgba(255,${120 - urg * 80},90,${0.6 + 0.4 * urg})`
  g.lineWidth = 2
  if (m.k === 'dash') {
    const dx = m.x2 - m.x, dy = m.y2 - m.y, l = Math.hypot(dx, dy) || 1
    const nx = -dy / l * m.r, ny = dx / l * m.r
    g.beginPath(); g.moveTo(m.x + nx, m.y + ny); g.lineTo(m.x2 + nx, m.y2 + ny); g.lineTo(m.x2 - nx, m.y2 - ny); g.lineTo(m.x - nx, m.y - ny); g.closePath()
    g.fill(); g.setLineDash([8, 6]); g.stroke(); g.setLineDash([])
    // chevrons
    g.fillStyle = `rgba(255,220,180,${0.3 + 0.5 * urg})`
    for (let i = 1; i < 6; i++) { const q = ((i / 6) + (animNow / 900)) % 1; const cx = m.x + dx * q, cy = m.y + dy * q; g.beginPath(); g.arc(cx, cy, 4, 0, Math.PI * 2); g.fill() }
  } else {
    g.beginPath(); g.arc(m.x, m.y, m.r, 0, Math.PI * 2); g.fill()
    g.setLineDash([6, 5]); g.stroke(); g.setLineDash([])
    g.fillStyle = `rgba(255,90,80,${0.35})`
    g.beginPath(); g.arc(m.x, m.y, m.r * urg, 0, Math.PI * 2); g.fill()
  }
}

// full resolution layer: numbers, names, telegraph counts
function drawFx(heard) {
  const g = fg
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.clearRect(0, 0, fc.width, fc.height)
  const S = P * DPR
  g.textAlign = 'center'; g.textBaseline = 'middle'
  // telegraph counts
  const sn = serverNow()
  if (st.mk) for (const m of Object.values(st.mk)) {
    const left = Math.max(0, Math.ceil((m.at - sn) / BEAT))
    const [sx, sy] = proj(m.x, m.y)
    g.font = `${18 * DPR}px DotGothic16`
    outline(g, String(left), sx * S, sy * S, '#ffd0c8', 3 * DPR)
  }
  // names
  g.font = `${12 * DPR}px DotGothic16`
  for (const p of pls.values()) {
    const [sx, sy] = proj(p.dx, p.dy, 46)
    const slot = slotOf(p.id)
    const mine = p.id === myId && !spectator
    const label = (slot + 1) + 'P ' + (mine ? '' : seatName(p.id))
    outline(g, label, sx * S, sy * S, SLOT_CSS[slot], 3 * DPR)
    if (p.dn) { g.font = `${14 * DPR}px DotGothic16`; outline(g, t('reviving'), sx * S, (sy - 10) * S, '#7fe8c8', 3 * DPR); g.font = `${12 * DPR}px DotGothic16` }
  }
  for (const tx of texts) {
    const k = tx.t / tx.life
    const rise = (1 - (1 - k) ** 2) * 16
    const [sx, sy] = proj(tx.x, tx.y, tx.z + rise)
    const pop = tx.big ? 1 + Math.max(0, 0.6 - k * 4) : 1 + Math.max(0, 0.3 - k * 3)
    g.globalAlpha = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1
    g.font = `${Math.round(tx.size * pop * DPR * (P / 2.2))}px DotGothic16`
    outline(g, tx.s, sx * S, sy * S, tx.c, 3 * DPR)
  }
  g.globalAlpha = 1
}
function outline(g, s, x, y, c, w) { g.lineWidth = w; g.strokeStyle = '#24172f'; g.lineJoin = 'round'; g.strokeText(s, x, y); g.fillStyle = c; g.fillText(s, x, y) }

// title / lobby backdrop: the plaza with drifting lanterns
const idleLanterns = Array.from({ length: 14 }, (_, i) => ({ x: 120 + Math.random() * 520, y: 100 + Math.random() * 300, f: Math.random() * 6, seed: i }))
function drawIdle() {
  camRot.a += 0.0016
  cam.x = ARENA.w / 2; cam.y = ARENA.h / 2 + 10
  V = view()
  const g = wg
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.fillStyle = '#1d1230'; g.fillRect(0, 0, W, H)
  const a = V.c, b = V.s * TILT, c = -V.s, d = V.c * TILT
  g.setTransform(a, b, c, d, V.ox - (a * cam.x + c * cam.y), V.oy - (b * cam.x + d * cam.y))
  if (groundPat) { g.fillStyle = groundPat; g.fillRect(-140, -130, ARENA.w + 280, ARENA.h + 260) }
  g.setTransform(1, 0, 0, 1, 0, 0)
  const list = []
  for (const pr of PROPS) { const [sx, sy] = proj(pr.x, pr.y); list.push({ sx, sy, o: pr, k: 'p' }) }
  for (const l of idleLanterns) { const [sx, sy] = proj(l.x, l.y); list.push({ sx, sy, o: l, k: 'l' }) }
  list.sort((u, v) => u.sy - v.sy)
  for (const it of list) {
    if (it.k === 'p') drawStack(g, it.o.name, it.sx, it.sy, it.o.f + camRot.a - Math.PI / 2, it.o.scale)
    else drawStack(g, 'lantern', it.sx, it.sy, it.o.f + titleT * 0.5, 1.15, 1, 4 + Math.sin(titleT * 3 + it.o.seed) * 2)
  }
  g.globalCompositeOperation = 'multiply'; g.fillStyle = '#8a6fb5'; g.fillRect(0, 0, W, H)
  g.globalCompositeOperation = 'lighter'
  for (const L of LAMPS) glow(g, L.x, L.y, L.z, L.r, L.c, 0.3)
  g.globalCompositeOperation = 'source-over'
  fg.setTransform(1, 0, 0, 1, 0, 0); fg.clearRect(0, 0, fc.width, fc.height)
}

// ---------------- music intensity ----------------
function updateMusicIntensity() {
  if (!st) return
  const sn = serverNow()
  const fever = !!(st.fv && st.fv.u > sn)
  const boss = st.wave >= 5 && st.ph === 'play'
  A.setIntensity({ intensity: (st.wave >= 2 ? 1 : 0) + (chainUI.n >= 15 ? 1 : 0), fever, boss, calm: st.ph === 'pick' })
}

// ---------------- HUD ----------------
let hudBeatK = -1
function updateHud(heard) {
  if (!st) return
  const sn = serverNow()
  $('score').textContent = (st.sc || 0).toLocaleString()
  if (st.wave) {
    $('waveName').textContent = st.wave >= 5 ? t('waveBoss') : t('wave', { w: st.wave }) + ' / 4'
    $('waveLeft').textContent = st.wave >= 5 ? '' : t('left', { n: st.left || 0 }) + (st.fc ? ' · ' + t('fullInPlay') : '')
  }
  const boss = [...ents.values()].find((e) => e.type === 'boss')
  show('bossbar', !!boss)
  if (boss) { $('bossName').textContent = ''; $('bossFill').style.width = (100 * boss.hp / boss.max).toFixed(1) + '%' }
  const fv = st.fv || { g: 0, u: 0 }
  const fever = fv.u > sn
  $('feverFill').style.width = (fever ? 100 * (fv.u - sn) / (BEAT * 32) : fv.g) + '%'
  $('feverbox').classList.toggle('on', fever)
  $('feverLbl').textContent = fever ? t('fever') : 'FEVER'
  // chain box fades after the chain ends
  if (st.ch && st.ch.n === 0 && chainUI.endAt && animNow > chainUI.endAt) { show('chainbox', false); chainUI.n = 0; chainUI.relay = null; chainUI.endAt = 0; $('relayLbl').textContent = '' }
  // player cards
  renderCards()
  // beat lane
  renderBeatLane(heard)
  // hints
  const p = myP()
  let hint = ''
  if (!spectator && st.wave === 1 && animNow < hintUntil) hint = t('teachHint') + '\n' + (animNow > hintUntil - 8000 ? t('teachHint2') : t('teachSafe'))
  $('hint').textContent = hint
  if (p && p.dn) $('hint').textContent = t('reviving')
}

function renderCards() {
  const seats = Object.entries(st.seats || {}).sort((a, b) => a[1].s - b[1].s)
  const key = seats.map(([id, s]) => { const p = st.pl && st.pl[id]; return id + (p ? p.hp + '/' + p.mx + p.dn + JSON.stringify(p.sk) : '') }).join('|') + text.locale
  if (key === cardsKey) return
  cardsKey = key
  const box = $('cards'); box.textContent = ''
  for (const [id, s] of seats) {
    const p = st.pl && st.pl[id]
    const el = document.createElement('div'); el.className = 'pc' + (p && p.dn ? ' down' : '')
    const por = document.createElement('div'); por.className = 'por'; por.style.backgroundImage = `url(${portraits[s.s]})`; por.style.borderColor = SLOT_CSS[s.s]
    const sl = document.createElement('span'); sl.className = 'slot'; sl.textContent = (s.s + 1) + 'P'; sl.style.color = SLOT_CSS[s.s]; por.append(sl)
    const hearts = document.createElement('div'); hearts.className = 'hearts'
    if (p) for (let i = 0; i < p.mx; i++) { const h = document.createElement('span'); h.textContent = '♥'; if (i >= p.hp) h.className = 'e'; hearts.append(h) }
    const nm = document.createElement('div'); nm.className = 'nm'; nm.textContent = id === myId ? t('you') : s.n
    const sk = document.createElement('div'); sk.className = 'sk'
    if (p && p.sk) for (const [k, n] of Object.entries(p.sk)) for (let i = 0; i < n; i++) { const c = document.createElement('i'); c.style.background = COLOR_CSS[SKILL_COLOR[k]]; sk.append(c) }
    el.append(por, hearts, nm, sk)
    box.append(el)
  }
}

const laneNotes = []
function renderBeatLane(heard) {
  const lane = $('lane')
  if (!laneNotes.length) for (let i = 0; i < 10; i++) { const n = document.createElement('div'); n.className = 'note'; lane.append(n); laneNotes.push(n) }
  if (!st.t0) return
  const k0 = Math.floor((heard - st.t0) / BEAT)
  const w = lane.clientWidth
  let i = 0
  for (let k = k0; k < k0 + 5; k++) {
    const dtB = (st.t0 + k * BEAT - heard) / BEAT // beats until this note
    for (const side of [-1, 1]) {
      const n = laneNotes[i++]
      if (dtB < -0.25) { n.style.display = 'none'; continue }
      n.style.display = ''
      n.style.left = (w / 2 + side * dtB * (w / 2) / 3.2) + 'px'
      n.style.opacity = dtB < 0 ? String(1 + dtB * 4) : '1'
      n.className = 'note' + (((k % 4) + 4) % 4 === 0 ? ' bar1' : '')
    }
  }
  if (k0 !== hudBeatK) { hudBeatK = k0; const bb = $('beatbar'); bb.classList.remove('pulse'); void bb.offsetWidth; bb.classList.add('pulse') }
}

// ---------------- lobby ----------------
$('readyBtn').onclick = () => {
  A.sfx.click()
  if (!room || !st) return
  const me = st.seats && st.seats[myId]
  room.send({ type: 'ready', v: !(me && me.r) })
}
let startingRound = false
$('startBtn').onclick = async () => {
  if (!room || st?.ph !== 'lobby' || st.host !== myId || addingBot || startingRound) return
  A.sfx.click()
  startingRound = true
  updateLobbyButtons()
  const currentRoom = room
  try {
    await startServiceFor(st.round + 1)
    if (room === currentRoom && st?.ph === 'lobby') room.send({ type: 'start' })
  } catch (e) { console.error(e); toast(t('startFailed')) }
  finally { startingRound = false; updateLobbyButtons() }
}
let addingBot = false
$('addBotBtn').onclick = async () => {
  if (addingBot || startingRound || st?.ph !== 'lobby' || st.host !== myId || Object.keys(st.seats).length >= 4) return
  A.sfx.click()
  addingBot = true
  updateLobbyButtons()
  try {
    if (devRoom) devRoom.addBot()
    else {
      try { await palcade.gameservice.bot.create() }
      catch (e) {
        if (!palcade.preview || !missingPreviewRoom(e) || Object.keys(st?.seats || {}).length !== 1) throw e
        await attachLocalRoom()
        devRoom.addBot()
        toast(t('previewBots'))
      }
    }
  } catch (e) { console.warn(e); toast(t('botFailed')) }
  finally { addingBot = false; updateLobbyButtons() }
}
function updateLobbyButtons() {
  const host = st?.host === myId
  $('addBotBtn').disabled = addingBot || startingRound || !host || st?.ph !== 'lobby' || Object.keys(st.seats).length >= 4
  $('startBtn').disabled = addingBot || startingRound
  $('readyBtn').disabled = addingBot || startingRound
}
let lobbyKey = ''
function renderLobby() {
  if (!st || !st.seats) return
  const lk = JSON.stringify([st.seats, st.host, myId, text.locale])
  if (lk !== lobbyKey) { lobbyKey = lk; buildSeats() }
  lobbyMessage()
}
function buildSeats() {
  const seats = $('seats'); seats.textContent = ''
  const bySlot = {}
  for (const [id, s] of Object.entries(st.seats)) bySlot[s.s] = [id, s]
  const isHost = st.host === myId
  for (let i = 0; i < 4; i++) {
    const el = document.createElement('div')
    if (!bySlot[i]) { el.className = 'seat empty'; el.textContent = t('empty'); seats.append(el); continue }
    const [id, s] = bySlot[i]
    el.className = 'seat'
    const por = document.createElement('div'); por.className = 'por'; por.style.backgroundImage = `url(${portraits[i]})`; por.style.borderColor = SLOT_CSS[i]
    const nm = document.createElement('div'); nm.className = 'nm'; nm.textContent = (i + 1) + 'P ' + s.n
    const tag = document.createElement('div'); tag.className = 'tag'
    tag.textContent = id === myId ? t('you') : s.k === 'bot' ? t('kindBot') : s.k === 'pal' ? t('kindPal') : t('kindHuman')
    if (st.host === id) tag.textContent += ' · ' + t('host')
    const rd = document.createElement('div'); rd.className = 'rd' + (s.r ? ' on' : ''); rd.textContent = s.r ? t('ready') : t('notReady')
    el.append(por, nm, tag, rd)
    if (isHost && s.k === 'bot') {
      const x = document.createElement('button'); x.className = 'x small'; x.textContent = t('removeBot')
      x.onclick = async () => { A.sfx.click(); try { if (devRoom) devRoom.removeBot(id); else await palcade.gameservice.bot.remove(id) } catch (e) { toast(t('botFailed')) } }
      el.append(x)
    }
    seats.append(el)
  }
  const me = st.seats[myId]
  $('readyBtn').textContent = me && me.r ? t('unreadyBtn') : t('readyBtn')
  $('startBtn').classList.toggle('hidden', !isHost)
  updateLobbyButtons()
  $('addBotBtn').title = isHost ? '' : t('hostOnlyBots')
}
function lobbyMessage() {
  const sn = serverNow()
  let msg = ''
  if (st.cd && st.cd > sn) msg = t('countdown', { s: Math.ceil((st.cd - sn) / 1000) })
  const waiting = Object.entries(st.seats).filter(([, s]) => s.k === 'human' && !s.r).map(([id, s]) => id === myId ? t('you') : s.n)
  if (waiting.length) msg += (msg ? '　' : '') + t('waitingFor', { names: waiting.join('、') })
  $('lobbyMsg').textContent = msg
}
setInterval(() => { if (screen === 'lobby') renderLobby(); if (screen === 'pick') renderPickTimer() }, 250)

// ---------------- picks ----------------
let pickSel = 0, lastPickKey = '', lastPickOpts = ''
function colorCount(sk, c) { let n = 0; for (const k in sk || {}) if (SKILL_COLOR[k] === c) n += sk[k]; return n }
function renderPicks() {
  if (!st || !st.pk || !myId) return
  const pk = st.pk[myId]
  const pkKey = JSON.stringify([pk, pickSel, text.locale, Object.values(st.pl || {}).map((p) => p.sk)])
  if (pkKey === lastPickKey) return
  const fresh = !lastPickKey || !pk || lastPickOpts !== JSON.stringify(pk.o)
  lastPickKey = pkKey; lastPickOpts = pk ? JSON.stringify(pk.o) : ''
  const box = $('pickCards'); box.textContent = ''
  box.classList.toggle('still', !fresh)
  const mine = (st.pl && st.pl[myId] && st.pl[myId].sk) || {}
  const teamHas = {}
  for (const [id, p] of Object.entries(st.pl || {})) for (const k in p.sk || {}) teamHas[SKILL_COLOR[k]] = true
  if (pk) pk.o.forEach((k, i) => {
    const c = SKILL_COLOR[k]
    const el = document.createElement('button'); el.className = 'card' + (pk.c === i ? ' pickedCard sel' : pickSel === i && pk.c < 0 ? ' sel' : '')
    const key = document.createElement('div'); key.className = 'key'; key.textContent = i + 1
    const col = document.createElement('div'); col.className = 'ccol col-' + c; col.textContent = t('c_' + c)
    const nm = document.createElement('div'); nm.className = 'cname'; nm.textContent = t(k)
    const ds = document.createElement('div'); ds.className = 'cdesc'; ds.textContent = t(k + '_d')
    const lvEl = document.createElement('div'); lvEl.className = 'clv'; lvEl.textContent = mine[k] ? t('lvUp', { n: mine[k] + 1 }) : t('lvNew')
    const tags = document.createElement('div'); tags.className = 'tags'
    if (!teamHas[c]) { const tg = document.createElement('span'); tg.className = 'tg'; tg.textContent = t('tagMissing'); tags.append(tg) }
    const sameColor = colorCount(mine, c)
    if (sameColor > 0 && sameColor < 3) {
      const tg = document.createElement('span'); tg.className = 'tg'
      tg.style.background = '#e0a91c'; tg.textContent = sameColor === 2 ? t('tagSet') : t('setProgress', { n: sameColor + 1 })
      tags.append(tg)
    }
    el.append(key, col, nm, ds, tags, lvEl)
    el.onclick = () => choosePick(i)
    el.onmouseenter = () => { if (pk.c < 0) { pickSel = i; for (const [j, c2] of [...box.children].entries()) c2.classList.toggle('sel', j === i) } }
    box.append(el)
  })
  show('pickWait', !!(pk && pk.c >= 0))
  // team builds
  const team = $('team'); team.textContent = ''
  const seats = Object.entries(st.seats || {}).sort((a, b) => a[1].s - b[1].s)
  const setNotes = new Set()
  let colors = 0
  for (const c of ['red', 'blue', 'gold', 'green']) if (teamHas[c]) colors++
  for (const [id, s] of seats) {
    const p = st.pl && st.pl[id]
    const el = document.createElement('div'); el.className = 'mate'
    const mn = document.createElement('div'); mn.className = 'mn'
    const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = SLOT_CSS[s.s]
    const nm = document.createElement('span'); nm.textContent = (s.s + 1) + 'P ' + (id === myId ? t('you') : s.n)
    mn.append(dot, nm)
    const chips = document.createElement('div'); chips.className = 'chips'
    const sk = (p && p.sk) || {}
    if (!Object.keys(sk).length) { const ch = document.createElement('span'); ch.className = 'chip none'; ch.textContent = t('nothingYet'); chips.append(ch) }
    for (const [k, n] of Object.entries(sk)) { const ch = document.createElement('span'); ch.className = 'chip'; ch.style.background = COLOR_CSS[SKILL_COLOR[k]]; ch.textContent = t(k) + (n > 1 ? ' ' + n : ''); chips.append(ch) }
    for (const c of ['red', 'blue', 'gold', 'green']) if (colorCount(sk, c) >= 3) setNotes.add(t('set_' + c))
    el.append(mn, chips); team.append(el)
  }
  const notes = [...setNotes]
  notes.push(t('colorProgress', { n: colors, p: Math.max(0, colors - 1) * 10 }))
  $('teamNote').textContent = notes.join('　')
  renderPickTimer()
}
function renderPickTimer() {
  if (!st?.pu) return
  const timer = t('pickSub', { s: Math.max(0, Math.ceil((st.pu - serverNow()) / 1000)) })
  $('pickSub').textContent = st.fc ? t('fullCombo') + ' · ' + timer : timer
}
function choosePick(i) {
  if (!st || !st.pk || !st.pk[myId] || st.pk[myId].c >= 0) return
  A.sfx.pick()
  room.send({ type: 'pick', i })
  if (!onboard.pick) { onboard.pick = true; analytics.logOnboardingFunnelStep(6, 'First skill picked') }
}

// ---------------- results ----------------
async function showResults(s) {
  const r = s.res
  if (!r) return
  show('picks', false); show('touch', false); show('hud', false); show('menu', false); show('how', false)
  local.charging = false
  if (spectator) return
  screen = 'results'
  show('results')
  r.win ? A.sfx.win() : A.sfx.lose()
  renderResults()
  analytics.reportResult({ outcome: r.win ? 'clear' : 'fail', stage: r.wave, score: r.score })
  if (roundFunnel) analytics.logFunnelStep('Round', roundFunnel, 7, r.win ? 'Won' : 'Lost')
  if (!onboard.done) { onboard.done = true; analytics.logOnboardingFunnelStep(7, 'Finished a round') }
  if (!scoreSubmitted.has(s.round)) {
    scoreSubmitted.add(s.round)
    try {
      const best = await palcade.gameservice.save.get('best')
      await palcade.gameservice.scores.submit(r.score)
      if (!best || r.score > best.score) { await palcade.gameservice.save.set('best', { score: r.score, chain: r.maxChain }); if (best) show('resBest') }
    } catch (e) { console.warn(e) }
  }
}
function renderResults() {
  if (!st || !st.res) return
  const r = st.res
  $('resTitle').textContent = r.win ? t('win') : t('lose')
  $('resSub').textContent = r.win ? t('winSub') : t('loseSub', { w: r.wave })
  const stats = $('resStats'); stats.textContent = ''
  for (const [k, v] of [['resScore', r.score.toLocaleString()], ['resChain', '×' + r.maxChain], ['resJust', r.just + '%'], ['resFull', (r.full || 0) + '/4'], ['resWave', r.wave >= 5 ? t('waveBoss') : t('wave', { w: r.wave })]]) {
    const el = document.createElement('div'); el.className = 'stat'
    const vv = document.createElement('div'); vv.className = 'v'; vv.textContent = v
    const kk = document.createElement('div'); kk.className = 'k'; kk.textContent = t(k)
    el.append(vv, kk); stats.append(el)
  }
  const team = $('resTeam'); team.textContent = ''
  for (const [id, s] of Object.entries(st.seats || {}).sort((a, b) => a[1].s - b[1].s)) {
    const sk = (r.seats[id] && r.seats[id].sk) || {}
    const el = document.createElement('div'); el.className = 'mate'
    const mn = document.createElement('div'); mn.className = 'mn'
    const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = SLOT_CSS[s.s]
    const nm = document.createElement('span'); nm.textContent = (s.s + 1) + 'P ' + (id === myId ? t('you') : s.n)
    mn.append(dot, nm)
    const chips = document.createElement('div'); chips.className = 'chips'
    for (const [k, n] of Object.entries(sk)) { const ch = document.createElement('span'); ch.className = 'chip'; ch.style.background = COLOR_CSS[SKILL_COLOR[k]]; ch.textContent = t(k) + (n > 1 ? ' ' + n : ''); chips.append(ch) }
    el.append(mn, chips); team.append(el)
  }
}
$('againBtn').onclick = () => {
  A.sfx.click()
  show('resBest', false)
  wantLobby = true
  if (room) room.send({ type: 'again' })
  enterLobby()
}

function refreshDynamic() {
  if (screen === 'lobby') renderLobby()
  if (screen === 'pick') renderPicks()
  if (screen === 'results') renderResults()
  if (st && chainUI.relay) $('relayLbl').textContent = t('relay', chainUI.relay)
  cardsKey = ''
}

// spectator screens (Astral Reef relay) are already in a room
if (palcade.room.current && palcade.room.current.spectator) {
  screen = 'spectate'; show('title', false); show('spectate'); attach(palcade.room.current)
}

requestAnimationFrame(frame)

// debug/testing hook for the preview harness
window.__game = { get dev() { return devRoom }, get st() { return st }, get local() { return local }, get screen() { return screen }, ents, pls, A }
