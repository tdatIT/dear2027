import type { PublicProfile } from '../src/api/types.ts'

/** The part of R2 that the Worker uses. */
export interface Bucket {
  get(key: string): Promise<{ body: ReadableStream; httpEtag: string; size: number } | null>
  put(key: string, value: ArrayBuffer, options: { httpMetadata: { contentType: string } }): Promise<unknown>
  delete(key: string): Promise<void>
}

export interface Env {
  AVATARS?: Bucket
  ASSETS: { fetch(request: Request): Promise<Response> }
  API_ORIGIN: string
  PROXY_SECRET?: string
}

const BASE = '/dear2027'
/** The old address. Links shared there must keep working. */
const OLD_HOST = 'game.4tlab.com'
const HOST = 'web.4tlab.com'
const API = `${BASE}/api/`
const AVATAR = `${BASE}/avatar/`
const AVATAR_MAX = 2 * 1024 * 1024

/** Headers for every call to the backend. Always overwrites what the browser sends. */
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
      // Google's 302 must reach the browser; the Worker does not follow it.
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

/** Pages opened at the old address go to the new one. Tabs still open from before are told to reload. */
function moved(url: URL): Response {
  if (!url.pathname.startsWith(API)) return Response.redirect(`https://${HOST}${url.pathname}${url.search}`, 302)
  return Response.json(
    { error: { code: 'moved', message: 'Dear2027 đã chuyển sang địa chỉ mới. Bạn tải lại trang nhé.' } },
    { status: 410, headers: { 'Cache-Control': 'no-store' } },
  )
}

async function sameSecret(given: string | null, secret?: string): Promise<boolean> {
  if (!given || !secret) return false
  const hash = async (s: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))
  const [a, b] = await Promise.all([hash(given), hash(secret)])
  return a.reduce((diff, x, i) => diff | (x ^ b[i]), 0) === 0
}

/**
 * Profile pictures in R2. Anyone with the link can view one. Only the backend, with PROXY_SECRET, may write and delete:
 * it has checked the sign-in and redrawn the picture before sending it here.
 */
async function avatar(request: Request, env: Env, url: URL): Promise<Response> {
  const plain = (status: number) => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } })
  const key = url.pathname.slice(AVATAR.length)
  if (!env.AVATARS || !/^[0-9a-f]{32}\.jpg$/.test(key)) return plain(404)

  if (request.method === 'GET' || request.method === 'HEAD') {
    const file = await env.AVATARS.get(key)
    if (!file) return plain(404)
    const headers = {
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'public, max-age=86400', // the privacy page promises one day at most
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'X-Content-Type-Options': 'nosniff',
      ETag: file.httpEtag,
    }
    const known = request.headers.get('If-None-Match') === file.httpEtag
    if (known || request.method === 'HEAD') {
      await file.body.cancel()
      return new Response(null, { status: known ? 304 : 200, headers })
    }
    return new Response(file.body, { headers: { ...headers, 'Content-Length': String(file.size) } })
  }

  if (!(await sameSecret(request.headers.get('X-Dear-Proxy-Secret'), env.PROXY_SECRET))) return plain(403)
  if (request.method === 'DELETE') {
    await env.AVATARS.delete(key)
    return plain(204)
  }
  if (request.method !== 'PUT') return plain(405)
  if (Number(request.headers.get('Content-Length')) > AVATAR_MAX) return plain(413)
  const data = await request.arrayBuffer()
  const head = new Uint8Array(data.slice(0, 3))
  if (data.byteLength > AVATAR_MAX) return plain(413)
  if (head[0] !== 0xff || head[1] !== 0xd8 || head[2] !== 0xff) return plain(415)
  await env.AVATARS.put(key, data, { httpMetadata: { contentType: 'image/jpeg' } })
  return plain(204)
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** Puts the inbox owner's name into the preview card. Only the name and the zodiac art, never a message. */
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
    const ours = url.pathname === BASE || url.pathname.startsWith(`${BASE}/`)
    if (url.hostname === OLD_HOST && ours) return moved(url)
    if (url.pathname.startsWith(API)) return proxyApi(request, env, url)
    if (url.pathname.startsWith(AVATAR)) return avatar(request, env, url)
    if (url.pathname === BASE) return Response.redirect(`${url.origin}${BASE}/${url.search}`, 301)
    if (url.pathname.startsWith(`${BASE}/u/`)) return profilePage(request, env, url)
    if (url.pathname.startsWith(`${BASE}/`)) return env.ASSETS.fetch(request)
    // The route "/dear2027*" also matches, say, /dear2027abc: hand that back to the origin site.
    return fetch(request)
  },
}
