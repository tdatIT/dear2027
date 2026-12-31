import type { PublicProfile } from '../src/api/types.ts'

export interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> }
  API_ORIGIN: string
  PROXY_SECRET?: string
}

const BASE = '/dear2027'
const API = `${BASE}/api/`

/** Header cho mọi lượt gọi backend. Luôn ghi đè giá trị mà trình duyệt gửi lên. */
function backendHeaders(request: Request, env: Env, from?: Headers): Headers {
  const headers = new Headers(from)
  headers.delete('X-Dear-Client-IP')
  headers.delete('X-Dear-Proxy-Secret')
  const ip = request.headers.get('CF-Connecting-IP')
  if (ip) headers.set('X-Dear-Client-IP', ip)
  if (env.PROXY_SECRET) headers.set('X-Dear-Proxy-Secret', env.PROXY_SECRET)
  return headers
}

async function proxyApi(request: Request, env: Env, url: URL): Promise<Response> {
  const target = new URL(url.pathname + url.search, env.API_ORIGIN)
  try {
    return await fetch(target, {
      method: request.method,
      headers: backendHeaders(request, env, request.headers),
      body: request.body,
      // 302 của Google phải về tới trình duyệt, Worker không tự đi theo.
      redirect: 'manual',
      cache: 'no-store',
    })
  } catch {
    return Response.json(
      { error: { code: 'internal', message: 'Máy chủ đang bận. Bạn thử lại sau ít phút nhé.' } },
      { status: 502, headers: { 'Cache-Control': 'no-store' } },
    )
  }
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** Chèn tên chủ hộp thư vào thẻ xem trước. Chỉ có tên và ảnh con giáp, không có nội dung tin. */
export function injectPreview(html: string, profile: Pick<PublicProfile, 'display_name'>, pageUrl: string): string {
  const name = escapeHtml(profile.display_name)
  const title = `Gửi gì đó cho ${name} nhé?`
  const description = `Gửi lời chúc hoặc câu hỏi năm mới cho ${name}, ẩn danh hay để tên đều được.`
  const setMeta = (doc: string, attr: string, value: string) =>
    doc.replace(new RegExp(`(<meta ${attr} content=")[^"]*(")`), (_, a: string, b: string) => a + value + b)
  let out = html.replace(/<title>[^<]*<\/title>/, () => `<title>${title}</title>`)
  out = setMeta(out, 'name="description"', description)
  out = setMeta(out, 'property="og:title"', title)
  out = setMeta(out, 'property="og:description"', description)
  return out.replace(
    '</head>',
    () => `<meta property="og:url" content="${escapeHtml(pageUrl)}" /><meta name="robots" content="noindex" /></head>`,
  )
}

async function profilePage(request: Request, env: Env, url: URL): Promise<Response> {
  const slug = url.pathname.slice(`${BASE}/u/`.length).split('/')[0]
  const page = env.ASSETS.fetch(new Request(new URL(`${BASE}/`, url), { headers: request.headers }))
  if (request.method !== 'GET' || !/^[a-z0-9._-]{1,64}$/.test(slug)) return page

  const profile = await fetch(new URL(`${API}v1/profiles/${slug}`, env.API_ORIGIN), {
    headers: backendHeaders(request, env),
    signal: AbortSignal.timeout(1500),
  })
    .then((r) => (r.ok ? (r.json() as Promise<PublicProfile>) : null))
    .catch(() => null)

  const shell = await page
  if (!profile || !shell.ok || shell.status !== 200) return shell
  const headers = new Headers(shell.headers)
  headers.delete('ETag')
  headers.delete('Content-Length')
  headers.set('Cache-Control', 'no-store')
  return new Response(injectPreview(await shell.text(), profile, url.origin + url.pathname), { status: 200, headers })
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname.startsWith(API)) return proxyApi(request, env, url)
    if (url.pathname === BASE) return Response.redirect(`${url.origin}${BASE}/${url.search}`, 301)
    if (url.pathname.startsWith(`${BASE}/u/`)) return profilePage(request, env, url)
    if (url.pathname.startsWith(`${BASE}/`)) return env.ASSETS.fetch(request)
    // Route "/dear2027*" cũng khớp ví dụ /dear2027abc: trả lại cho trang gốc.
    return fetch(request)
  },
}
