import { afterEach, describe, expect, it, vi } from 'vitest'
import worker, { injectPreview, type Bucket, type Env } from '../worker/index.ts'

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

describe('ảnh đại diện', () => {
  const KEY = `${'a1'.repeat(16)}.jpg`
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
  const files = new Map<string, ArrayBuffer>()
  const bucket: Bucket = {
    get: async (k) => {
      const data = files.get(k)
      return data ? { body: new Response(data).body!, httpEtag: '"e"', size: data.byteLength } : null
    },
    put: async (k, data) => { files.set(k, data) },
    delete: async (k) => { files.delete(k) },
  }
  const call = (method: string, key = KEY, headers: Record<string, string> = {}, body?: BodyInit) =>
    worker.fetch(new Request(`https://game.example/dear2027/avatar/${key}`, { method, headers, body }), { ...env, AVATARS: bucket })
  const secret = { 'X-Dear-Proxy-Secret': 's3' }
  afterEach(() => files.clear())

  it('backend lưu được, ai cũng xem được, backend xóa được', async () => {
    expect((await call('PUT', KEY, secret, JPEG)).status).toBe(204)
    const r = await call('GET')
    expect([r.status, r.headers.get('Content-Type'), r.headers.get('X-Content-Type-Options')]).toEqual([200, 'image/jpeg', 'nosniff'])
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(JPEG)
    expect((await call('GET', KEY, { 'If-None-Match': '"e"' })).status).toBe(304)
    expect((await call('DELETE', KEY, secret)).status).toBe(204)
    expect((await call('GET')).status).toBe(404)
  })
  it('người ngoài không ghi hay xóa được', async () => {
    files.set(KEY, JPEG.buffer)
    for (const h of [{}, { 'X-Dear-Proxy-Secret': 'gia' }] as Record<string, string>[]) {
      expect((await call('PUT', KEY, h, JPEG)).status).toBe(403)
      expect((await call('DELETE', KEY, h)).status).toBe(403)
    }
    const open = await worker.fetch(new Request(`https://game.example/dear2027/avatar/${KEY}`, { method: 'DELETE', headers: { 'X-Dear-Proxy-Secret': 'undefined' } }), { ...env, PROXY_SECRET: undefined, AVATARS: bucket })
    expect(open.status).toBe(403)
    expect(files.size).toBe(1)
  })
  it('từ chối tên lạ, file không phải JPEG và file trên 2 MB', async () => {
    expect((await call('PUT', '..%2Fkhac', secret, JPEG)).status).toBe(404)
    expect((await call('PUT', KEY, secret, '<svg/>')).status).toBe(415)
    const big = new Uint8Array(2 * 1024 * 1024 + 1)
    big.set(JPEG)
    expect((await call('PUT', KEY, secret, big)).status).toBe(413)
    expect(files.size).toBe(0)
  })
  it('chưa gắn bucket thì trả 404', async () => {
    expect((await get(`/dear2027/avatar/${KEY}`)).status).toBe(404)
  })
})

describe('địa chỉ cũ', () => {
  const old = (path: string) => worker.fetch(new Request(`https://game.4tlab.com${path}`), env)
  it.each(['/dear2027', '/dear2027/', '/dear2027/u/minhanh?a=1'])('chuyển %s sang địa chỉ mới', async (path) => {
    const r = await old(path)
    expect([r.status, r.headers.get('Location')]).toEqual([302, `https://web.4tlab.com${path}`])
  })
  it('báo tab cũ tải lại, không gọi backend', async () => {
    const f = backend(new Response('{}'))
    expect((await old('/dear2027/api/v1/me')).status).toBe(410)
    expect(f).not.toHaveBeenCalled()
  })
  it('không đụng đường dẫn khác của trang loto', async () => {
    backend(new Response('loto'))
    expect(await (await old('/dear2027abc')).text()).toBe('loto')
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
