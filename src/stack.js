// Sprite stacking: each model is a strip of horizontal slices (bottom first).
// A slice is drawn rotated and squashed by the camera tilt, one pixel above the previous one.
export const TILT = 0.62

const sheets = {}
export async function loadStacks(base, onEach) {
  const meta = await (await fetch(base + 'stacks.json')).json()
  await Promise.all(Object.entries(meta).map(async ([name, m]) => {
    const img = await loadImage(base + name + '.png')
    sheets[name] = { ...m, img }
    onEach && onEach()
  }))
  return Object.keys(meta).length
}

export function loadImage(src) {
  return new Promise((res, rej) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = rej; i.src = src })
}

// Material masks use slice height and position to protect the headband, skin, mallet and shoes.
export function recolor(name, newName, hue) {
  const s = sheets[name]
  const c = document.createElement('canvas')
  c.width = s.img.width; c.height = s.img.height
  const g = c.getContext('2d')
  g.drawImage(s.img, 0, 0)
  tintCostume(g, c.width, c.height, hue, (x) => {
    const z = Math.floor(x / s.w), bodyX = x % s.w
    if (z >= 8 && z <= 15 && bodyX >= 11) return 'coat'
    if (z >= 16 && bodyX >= 10) return 'hair'
    return null
  })
  sheets[newName] = { ...s, img: c }
}

export function tintCostume(g, width, height, hue, materialAt) {
  const pixels = g.getImageData(0, 0, width, height)
  const p = pixels.data
  for (let i = 0; i < p.length; i += 4) {
    if (!p[i + 3]) continue
    const x = (i / 4) % width, y = Math.floor(i / 4 / width)
    const material = materialAt(x, y)
    if (!material) continue
    const [r, green, b] = [p[i], p[i + 1], p[i + 2]]
    const sat = (r - Math.min(green, b)) / Math.max(r, 1)
    const coat = material === 'coat' && r > 65 && r > b && r > green && sat > 0.42 && Math.abs(green - b) < r * 0.2
    const hair = material === 'hair' && r > 34 && r < 150 && r >= green && r >= b &&
      b >= r * 0.55 && green < r * 0.91 && Math.abs(green - b) < 28
    if (!coat && !hair) continue
    const rgb = hsv(hue, Math.min(1, sat * (hair ? 0.8 : 1)), r / 255)
    for (let channel = 0; channel < 3; channel++) p[i + channel] = rgb[channel] * 255
  }
  g.putImageData(pixels, 0, 0)
}

/** a white silhouette version for hit flashes */
export function whiten(name, newName) {
  const s = sheets[name]
  const c = document.createElement('canvas')
  c.width = s.img.width; c.height = s.img.height
  const g = c.getContext('2d')
  g.drawImage(s.img, 0, 0)
  g.globalCompositeOperation = 'source-atop'
  g.fillStyle = '#fff6e0'
  g.fillRect(0, 0, c.width, c.height)
  sheets[newName] = { ...s, img: c }
}

function hsv(h, s, v) {
  const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)) }
  return [f(5), f(3), f(1)]
}

export function sheet(name) { return sheets[name] }

/**
 * Draw a stack with its base centre at screen (sx, sy).
 * rot: total rotation on screen (object facing + camera), scale: pixels per voxel,
 * spacing: slice spacing multiplier (squash and stretch), lift: pixels above the ground
 */
export function drawStack(g, name, sx, sy, rot, scale = 1, spacing = 1, lift = 0, alpha = 1) {
  const s = sheets[name]
  if (!s) return
  const c = Math.cos(rot) * scale, sn = Math.sin(rot) * scale
  const a = c, b = sn * TILT, cc = -sn, d = c * TILT
  const w = s.w, h = s.d, img = s.img
  const step = scale * spacing
  if (alpha !== 1) g.globalAlpha = alpha
  // draw each slice twice when a slice is taller than one pixel, so the walls have no gaps
  const reps = step > 1.2 ? Math.ceil(step) : 1
  for (let k = 0; k < s.n; k++) {
    for (let r = 0; r < reps; r++) {
      const y = sy - lift - (k + r / reps) * step
      g.setTransform(a, b, cc, d, sx, y)
      g.drawImage(img, k * w, 0, w, h, -w / 2, -h / 2, w, h)
    }
  }
  g.setTransform(1, 0, 0, 1, 0, 0)
  if (alpha !== 1) g.globalAlpha = 1
}

export function stackHeight(name, scale = 1, spacing = 1) {
  const s = sheets[name]
  return s ? s.n * scale * spacing : 0
}
