import { afterEach, describe, expect, it, vi } from 'vitest'
import worker, { injectPreview, type Env } from '../worker/index.ts'

const HTML = '<html><head><title>Dear2027</title><meta name="description" content="x" /><meta property="og:title" content="x" /><meta property="og:description" content="x" /></head></html>'
const assets = vi.fn(async (_: Request) => new Response(HTML, { headers: { 'Content-Type': 'text/html', ETag: '"1"' } }))
const env: Env = { ASSETS: { fetch: assets }, API_ORIGIN: 'https://api.example', PROXY_SECRET: 's3' }
const backend = (reply: Response | Error) => {
  const f = vi.fn(async (_url: URL, _init: RequestInit) => {
    if (reply instanceof Error) throw reply
    return reply
  })
  vi.stubGlobal('fetch', f)
  return f
}
afterEach(() => { vi.unstubAllGlobals(); assets.mockClear() })
const get = (path: string, init?: RequestInit) => worker.fetch(new Request(`https://game.example${path}`, init), env)

describe('proxy API', () => {
  it('giữ đường dẫn, ghi đè header nội bộ, không tự đi theo chuyển hướng', async () => {
    const f = backend(new Response(null, { status: 302, headers: { Location: 'https://accounts.example' } }))
    const r = await get('/dear2027/api/v1/auth/google?intent=delete', { headers: { 'CF-Connecting-IP': '1.2.3.4', 'X-Dear-Client-IP': '9.9.9.9', 'X-Dear-Proxy-Secret': 'gia', Cookie: 'a=b' } })
    expect(r.status).toBe(302)
    const [url, init] = f.mock.calls[0]
    const h = init.headers as Headers
    expect(String(url)).toBe('https://api.example/dear2027/api/v1/auth/google?intent=delete')
    expect(init.redirect).toBe('manual')
    expect([h.get('X-Dear-Client-IP'), h.get('X-Dear-Proxy-Secret'), h.get('Cookie')]).toEqual(['1.2.3.4', 's3', 'a=b'])
  })
  it('không chuyển IP giả khi thiếu IP thật', async () => {
    const f = backend(new Response('{}'))
    await get('/dear2027/api/v1/me', { headers: { 'X-Dear-Client-IP': '9.9.9.9' } })
    expect((f.mock.calls[0][1].headers as Headers).has('X-Dear-Client-IP')).toBe(false)
  })
  it('backend tắt thì trả lỗi đúng dạng', async () => {
    backend(new Error('down'))
    const r = await get('/dear2027/api/v1/me')
    expect(r.status).toBe(502)
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe('internal')
  })
})

describe('trang', () => {
  it('thêm dấu gạch chéo cho đường dẫn gốc', async () => {
    const r = await get('/dear2027?a=1')
    expect([r.status, r.headers.get('Location')]).toEqual([301, 'https://game.example/dear2027/?a=1'])
  })
  it('chèn tên vào thẻ xem trước', async () => {
    for (const slug of ['minh.anh_27', 'minh-anh-7k2f']) {
      backend(Response.json({ display_name: 'Minh Anh' }))
      const r = await get(`/dear2027/u/${slug}`)
      expect(await r.text()).toContain('<title>Gửi gì đó cho Minh Anh nhé?</title>')
      expect(r.headers.get('ETag')).toBeNull()
    }
  })
  it('backend lỗi thì vẫn trả trang', async () => {
    backend(new Error('down'))
    const r = await get('/dear2027/u/minh-anh-7k2f')
    expect([r.status, await r.text()]).toEqual([200, HTML])
  })
  it('tên có ký tự HTML không thoát ra ngoài', () => {
    const out = injectPreview(HTML, { display_name: '"><script>$&\'' }, 'https://x/"y')
    expect(out).not.toContain('<script>')
    expect(out).toContain('&quot;&gt;&lt;script&gt;$&amp;&#39;')
  })
  it('đường dẫn chỉ giống phần đầu thì trả về trang gốc', async () => {
    const f = backend(new Response('gốc'))
    expect(await (await get('/dear2027abc')).text()).toBe('gốc')
    expect(f).toHaveBeenCalledOnce()
    expect(assets).not.toHaveBeenCalled()
  })
})
