import type { Profile } from '../api/types'
import { goat } from '../art/zodiac'
import { COLORS, initial, showUrl } from './util'

export const INVITE = 'Gửi mình một lời chúc hay câu hỏi nhé!'

export const SHARE_THEMES = [
  { bg: '#B5121B', ink: '#FFF3CF', art: '#F7C64F', label: 'Nền đỏ' },
  { bg: '#FFF1CC', ink: '#3B0A0F', art: '#C8141E', label: 'Nền kem' },
  { bg: '#3D0A10', ink: '#FFF3CF', art: '#F7C64F', label: 'Nền đêm' },
]
export interface ShareContent {
  name: string
  from: string
  question: string
  answer: string
  link: string
  theme: (typeof SHARE_THEMES)[number]
}

// Drawn on a 360 x 640 frame, then scaled up to 1080 x 1920.
const W = 360
const H = 640
const SCALE = 3
const PAD = 24

export function wrap(measure: (s: string) => number, text: string, width: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(/\s+/)) {
    const joined = line ? `${line} ${word}` : word
    if (measure(joined) <= width) {
      line = joined
      continue
    }
    if (line) lines.push(line)
    line = ''
    // A word longer than the line is cut by character.
    for (const ch of word) {
      if (line && measure(line + ch) > width) {
        lines.push(line)
        line = ''
      }
      line += ch
    }
  }
  if (line) lines.push(line)
  return lines
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

/** Draws the image on the device; the question is sent nowhere. */
export async function drawShareImage(canvas: HTMLCanvasElement, c: ShareContent): Promise<void> {
  const sample = c.name + c.from + c.question + c.answer + c.link
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-16 0 350 300" width="1050" height="900">${goat(c.theme.art, c.theme.bg)}</svg>`
  const [art] = await Promise.all([
    loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`),
    ...[700, 800, 900].map((w) => document.fonts.load(`${w} 20px Nunito`, sample)),
  ])
  canvas.width = W * SCALE
  canvas.height = H * SCALE
  const g = canvas.getContext('2d')!
  g.scale(SCALE, SCALE)
  g.fillStyle = c.theme.bg
  g.fillRect(0, 0, W, H)
  g.textBaseline = 'alphabetic'

  const font = (weight: number, size: number) => { g.font = `${weight} ${size}px Nunito, system-ui, sans-serif` }
  const measure = (s: string) => g.measureText(s).width
  const text = (lines: string[], x: number, top: number, size: number, leading: number) =>
    lines.forEach((l, i) => g.fillText(l, x, top + i * size * leading + (size * leading) / 2 + size * 0.35))

  g.fillStyle = c.theme.ink
  font(900, 17)
  g.textAlign = 'right'
  g.fillText('2027', W - PAD, PAD + 17)
  const yearWidth = measure('2027')
  g.textAlign = 'left'
  g.fillText(wrap(measure, c.name, W - 2 * PAD - yearWidth - 12)[0], PAD, PAD + 17)

  // A long question gets smaller text, so there is always room for the answer and the art.
  const inner = W - 2 * PAD - 36
  let qSize = 18
  let qLines: string[]
  do {
    font(700, qSize)
    qLines = wrap(measure, c.question, inner)
  } while (qLines.length * qSize * 1.35 > 190 && --qSize > 11)
  const boxTop = PAD + 36
  const boxHeight = 16 + 20 + 4 + qLines.length * qSize * 1.35 + 16
  g.fillStyle = '#FFFFFF'
  g.beginPath()
  g.roundRect(PAD, boxTop, W - 2 * PAD, boxHeight, 22)
  g.fill()
  g.fillStyle = '#6B4A48'
  font(700, 14.5)
  text([wrap(measure, c.from, inner)[0]], PAD + 18, boxTop + 16, 14.5, 1.38)
  g.fillStyle = '#3B0A0F'
  font(700, qSize)
  text(qLines, PAD + 18, boxTop + 40, qSize, 1.35)

  const answerTop = boxTop + boxHeight + 16
  let aSize = 27
  let aLines: string[]
  do {
    font(900, aSize)
    aLines = wrap(measure, c.answer, W - 2 * PAD)
  } while (aLines.length * aSize * 1.25 > 150 && --aSize > 16)
  g.fillStyle = c.theme.ink
  text(aLines, PAD, answerTop, aSize, 1.25)

  font(800, 15)
  let lSize = 15
  while (measure(c.link) > W - 2 * PAD && lSize > 9) font(800, --lSize)
  g.textAlign = 'center'
  const linkY = H - PAD
  g.fillText(c.link, W / 2, linkY)

  const artTop = answerTop + aLines.length * aSize * 1.25 + 12
  const room = linkY - lSize - 14 - artTop
  const height = Math.min(room, ((W - 2 * PAD) * 300) / 350)
  if (height > 40) g.drawImage(art, (W - (height * 350) / 300) / 2, linkY - lSize - 14 - height, (height * 350) / 300, height)
}

/** The card that invites wishes, laid out like the one shown when the link is copied. */
export async function drawCardImage(canvas: HTMLCanvasElement, p: Pick<Profile, 'display_name' | 'avatar_color' | 'avatar_url' | 'url'>): Promise<void> {
  const [bg, ink, gold] = ['#B5121B', '#FFF3CF', '#F7C64F']
  const link = showUrl(p.url)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-16 0 350 300" width="1050" height="900">${goat(gold, bg)}</svg>`
  const [art, photo] = await Promise.all([
    loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`),
    // When the profile picture fails to load, draw the letter, as on the screen.
    p.avatar_url ? loadImage(p.avatar_url).catch(() => null) : null,
    ...[800, 900].map((w) => document.fonts.load(`${w} 20px Nunito`, p.display_name + INVITE + link)),
  ])
  canvas.width = W * SCALE
  canvas.height = H * SCALE
  const g = canvas.getContext('2d')!
  g.scale(SCALE, SCALE)
  g.imageSmoothingQuality = 'high'
  g.fillStyle = bg
  g.fillRect(0, 0, W, H)
  const font = (weight: number, size: number) => { g.font = `${weight} ${size}px Nunito, system-ui, sans-serif` }
  const measure = (s: string) => g.measureText(s).width
  const text = (lines: string[], x: number, top: number, size: number, leading: number) =>
    lines.forEach((l, i) => g.fillText(l, x, top + (i + 0.5) * size * leading + size * 0.35))

  const top = 40
  const face = 76
  const color = COLORS[p.avatar_color]
  g.save()
  g.beginPath()
  g.arc(PAD + face / 2, top + face / 2, face / 2, 0, 2 * Math.PI)
  g.fillStyle = color.bg
  g.fill()
  g.textAlign = 'center'
  if (photo) {
    g.clip()
    const side = Math.min(photo.naturalWidth, photo.naturalHeight)
    g.drawImage(photo, (photo.naturalWidth - side) / 2, (photo.naturalHeight - side) / 2, side, side, PAD, top, face, face)
  } else {
    g.fillStyle = color.ink
    font(800, 33)
    text([initial(p.display_name)], PAD + face / 2, top + face / 2 - 16.5, 33, 1)
  }
  g.restore()

  g.fillStyle = ink
  g.textAlign = 'right'
  font(900, 19)
  g.fillText('2027', W - PAD, top + 17)
  const nameX = PAD + face + 14
  const nameWidth = W - PAD - measure('2027') - 10 - nameX
  g.textAlign = 'left'
  let nSize = 24
  let name: string[]
  do {
    font(800, nSize)
    name = wrap(measure, p.display_name, nameWidth)
  } while (name.length > 3 && --nSize > 14)
  text(name, nameX, top + face / 2 - (name.length * nSize * 1.2) / 2, nSize, 1.2)

  const inviteTop = top + face + 24
  font(900, 28)
  const invite = wrap(measure, INVITE, W - 2 * PAD)
  text(invite, PAD, inviteTop, 28, 1.22)

  let lSize = 16
  let lines: string[]
  do {
    font(800, lSize)
    lines = wrap(measure, link, W - 2 * PAD - 28)
  } while (lines.length > 1 && --lSize > 13)
  const pill = lines.length * lSize * 1.4 + 26
  const pillTop = H - 32 - pill
  g.fillStyle = ink
  g.beginPath()
  g.roundRect(PAD, pillTop, W - 2 * PAD, pill, 20)
  g.fill()
  g.fillStyle = '#8A0F16'
  g.textAlign = 'center'
  text(lines, W / 2, pillTop + 13, lSize, 1.4)

  const artTop = inviteTop + invite.length * 28 * 1.22 + 12
  const height = Math.min(pillTop - 14 - artTop, ((W - 2 * PAD) * 300) / 350)
  const width = (height * 350) / 300
  g.drawImage(art, (W - width) / 2, artTop + (pillTop - 14 - artTop - height) / 2, width, height)
}
