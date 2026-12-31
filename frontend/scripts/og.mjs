// Redraws public/og.png (1200 x 630) with the Chrome on this computer: node scripts/og.mjs
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { goat, horse } from '../src/art/zodiac.ts'

const font = (name) => readFileSync(new URL(`../src/fonts/${name}`, import.meta.url), 'base64')
const face = (name, range) => `@font-face{font-family:N;font-weight:200 1000;src:url(data:font/woff2;base64,${font(name)});unicode-range:${range}}`
const css = readFileSync(new URL('../src/fonts/nunito.css', import.meta.url), 'utf8')
const faces = [...css.matchAll(/url\(['"]?\.\/([^'")]+)['"]?\)[\s\S]*?unicode-range:\s*([^;}]+)/g)].map((m) => face(m[1], m[2])).join('')
const art = (body) => `<svg viewBox="-16 0 350 300" width="350">${body}</svg>`
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
await page.setContent(`<style>${faces}
*{margin:0;box-sizing:border-box}body{width:1200px;height:630px;font-family:N;color:#fff;background:linear-gradient(#2E070C,#74141E);padding:64px 72px;position:relative;overflow:hidden}
h1{font-size:170px;font-weight:900;letter-spacing:-.05em;line-height:1;color:#F7C64F}p{font-size:46px;font-weight:800;line-height:1.25;margin-top:20px;width:520px}
.a{position:absolute;right:24px;bottom:0;display:flex}.a svg+svg{margin-left:-28px}</style>
<h1>2027</h1><p>Bạn muốn nghe gì cho năm mới?</p><div class="a">${art(horse('#F7C64F', '#4A0C14'))}${art(goat('#D9443A', '#FFECB5'))}</div>`)
await page.evaluate(() => document.fonts.ready)
await page.screenshot({ path: new URL('../public/og.png', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1') })
await browser.close()
