// Draws a share link's preview picture (1200×630) in the browser when the share is made or updated, in the
// site card's style: cream ruled paper, the M mark, a serif title, and a tilted card of real snippets.
// The server only stores and hands it out (Cloudflare's free plan can't afford to draw it).
import { shareCard } from './preview'

const W = 1200, H = 630
const C = { bg: '#F2EEE4', line: 'rgba(80,70,40,0.07)', ink: '#1E1D19', muted: '#64615A', green: '#4F6D3A', paper: '#FBFAF6', edge: '#E2DDD0' }
const SERIF = 'Newsreader, Georgia, serif', SANS = '"Hanken Grotesk", system-ui, sans-serif'
const MAX_CHARS = 390_000 // the server's limit is 400k base64 characters

type G = CanvasRenderingContext2D

/** Split text into at most `max` lines that fit `width`; the last one ends in … if anything was cut. */
function wrap(g: G, text: string, width: number, max: number): string[] {
  const words = text.split(' ').filter(Boolean)
  const lines: string[] = []
  let cur = ''
  for (let i = 0; i < words.length; i++) {
    const next = cur ? `${cur} ${words[i]}` : words[i]
    if (g.measureText(next).width <= width || !cur) { cur = next; continue }
    lines.push(cur); cur = words[i]
    if (lines.length === max) { lines[max - 1] = fit(g, `${lines[max - 1]} ${words.slice(i).join(' ')}`, width); return lines }
  }
  if (cur) lines.push(clip(g, cur, width))
  return lines
}
function fit(g: G, text: string, width: number): string {
  let t = text
  while (t.length > 1 && g.measureText(`${t}…`).width > width) t = t.slice(0, -1)
  return `${t.trimEnd()}…`
}
const clip = (g: G, text: string, width: number) => (g.measureText(text).width <= width ? text : fit(g, text, width))
const font = (g: G, f: string, spacing = 0) => { g.font = f; if ('letterSpacing' in g) (g as G & { letterSpacing: string }).letterSpacing = `${spacing}px` }
function pill(g: G, x: number, y: number, w: number, h: number, r: number) { g.beginPath(); g.roundRect(x, y, w, h, r) }

/** The picture as base64 (PNG, or JPEG if the PNG is too big), or null where there's no canvas. */
export async function drawShareImage(kind: string, title: string, payload: unknown): Promise<string | null> {
  if (typeof document === 'undefined') return null
  await Promise.all([`400 40px ${SERIF}`, `400 20px ${SANS}`, `600 20px ${SANS}`].map((f) => document.fonts.load(f).catch(() => null)))
  const card = shareCard(kind, title, payload)
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H
  const g = cv.getContext('2d')
  if (!g || !('roundRect' in g)) return null
  g.textBaseline = 'alphabetic'

  g.fillStyle = C.bg; g.fillRect(0, 0, W, H)
  g.fillStyle = C.line; for (let y = 41; y < H; y += 42) g.fillRect(0, y, W, 1)

  // The mark.
  g.fillStyle = C.green; pill(g, 64, 64, 62, 62, 14); g.fill()
  g.fillStyle = '#fff'; font(g, `400 44px ${SERIF}`); g.textAlign = 'center'; g.fillText('M', 95, 110); g.textAlign = 'left'
  g.fillStyle = C.ink; font(g, `400 40px ${SERIF}`); g.fillText('Mneme', 142, 108)

  const left = card.samples.length ? 600 : 1072
  let y = 194
  g.fillStyle = C.green; font(g, `600 21px ${SANS}`, 2.5); g.fillText(card.label.toUpperCase(), 64, y); font(g, `600 21px ${SANS}`)
  const size = card.title.length > 60 ? 54 : card.title.length > 32 ? 64 : 76
  g.fillStyle = C.ink; font(g, `400 ${size}px ${SERIF}`)
  y += 14
  for (const line of wrap(g, card.title, left, 3)) { y += size * 1.08; g.fillText(line, 64, y - size * 0.22) }
  if (card.summary) {
    g.fillStyle = C.muted; font(g, `400 25px ${SANS}`); y += 18
    for (const line of wrap(g, card.summary, left, 3)) { y += 35; g.fillText(line, 64, y - 9) }
  }
  if (card.chips.length) {
    font(g, `400 22px ${SANS}`); let x = 64; y += 26
    card.chips.forEach((chip, i) => {
      const w = Math.min(g.measureText(chip).width + 36, left)
      if (x + w > 64 + left) { x = 64; y += 52 }
      if (y + 42 > H - 30) return
      pill(g, x, y, w, 42, 21)
      if (i === 0) { g.fillStyle = C.green; g.fill(); g.fillStyle = '#fff' } else { g.fillStyle = C.paper; g.fill(); g.strokeStyle = C.edge; g.lineWidth = 1.5; g.stroke(); g.fillStyle = C.ink }
      g.fillText(clip(g, chip, w - 36), x + 18, y + 29)
      x += w + 10
    })
  }

  // A tilted card of real snippets, bleeding off the right edge.
  if (card.samples.length) {
    const px = 724, py = 92, pw = 500, ph = 470
    g.save()
    g.translate(px + pw / 2, py + ph / 2); g.rotate((-2.5 * Math.PI) / 180); g.translate(-pw / 2, -ph / 2)
    g.shadowColor = 'rgba(60,50,20,0.13)'; g.shadowBlur = 40; g.shadowOffsetY = 18
    g.fillStyle = C.paper; pill(g, 0, 0, pw, ph, 18); g.fill()
    g.shadowColor = 'transparent'; g.strokeStyle = C.edge; g.lineWidth = 1.5; g.stroke()
    g.clip()
    let sy = 30
    card.samples.forEach((s, i) => {
      if (i) { sy += 18; g.fillStyle = C.edge; g.fillRect(32, sy, pw - 64, 1); sy += 18 }
      const q = s.head === 'Question'
      if (q) { g.fillStyle = C.green; font(g, `600 16px ${SANS}`, 1.5); sy += 18; g.fillText('QUESTION', 32, sy); font(g, `600 16px ${SANS}`) }
      else { g.fillStyle = C.ink; font(g, `400 27px ${SERIF}`); sy += 27; g.fillText(clip(g, s.head, pw - 64), 32, sy) }
      if (s.body) { g.fillStyle = C.muted; font(g, `400 19px ${SANS}`); sy += 6; for (const line of wrap(g, s.body, pw - 64, 3)) { sy += 26.6; g.fillText(line, 32, sy - 6) } }
    })
    g.restore()
  }

  const png = cv.toDataURL('image/png').split(',')[1]
  if (png.length <= MAX_CHARS) return png
  const jpg = cv.toDataURL('image/jpeg', 0.88).split(',')[1]
  return jpg.length <= MAX_CHARS ? jpg : null
}
