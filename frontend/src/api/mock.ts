// A fake backend in memory, only for "npm run dev:mock". It is not part of the real build.
import type { ErrorCode, InboxMessage, Me, OpenReport } from './types'

const qs = new URLSearchParams(location.search)
const day = (n: number) => new Date(Date.now() - n * 864e5).toISOString()
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
const msg = (n: number, kind: 'wish' | 'question', body: string, sender: string | null, is_public: boolean, answer?: string): InboxMessage => ({
  id: id(n), kind, body, anonymous: !sender, ...(sender ? { sender_name: sender } : {}),
  is_public, visible: is_public && kind === 'wish', reported: false, blocked: false, ...(answer ? { answer } : {}), created_at: day(n),
})

let signedIn = qs.get('khach') === null && !/\/(dang-ky|dang-nhap)/.test(location.pathname) || qs.has('google')
const me: Me = {
  id: id(0),
  login: qs.has('google') ? 'google' : 'username',
  username: qs.has('google') ? undefined : 'minhanh',
  is_admin: qs.has('admin'),
  profile: {
    slug: 'minhanh', url: 'https://web.4tlab.com/dear2027/u/minhanh', display_name: 'Minh Anh',
    greeting: 'Kể mình nghe một điều bạn mong mình làm được trong năm 2027 nhé!', avatar_color: 'gold',
    wishes_public: true, questions_public: false, onboarded: !qs.has('google') || qs.get('google') === 'cu',
  },
}
let messages: InboxMessage[] = qs.has('trong') ? [] : [
  msg(1, 'wish', 'Chúc bạn một năm ngủ đủ giấc và cười nhiều hơn.', null, true),
  msg(2, 'wish', 'Năm nay nhất định mình phải đi Đà Lạt cùng nhau!', 'Hà', true),
  msg(3, 'wish', 'Mong em đủ can đảm làm điều em đã kể với anh.', 'Anh Tuấn', false),
  msg(4, 'question', 'Điều gì ở 2026 bạn muốn để lại phía sau?', null, false),
  msg(5, 'question', 'Năm 2027 bạn muốn học thêm điều gì nhất?', 'Linh', true, 'Học bơi, lần này thật đấy.'),
]

let reports: OpenReport[] = qs.has('trong') ? [] : [
  { id: '01a2cb00-0000-7000-8000-000000000012', reason: 'spam', note: '', kind: 'wish', body: 'Vay nhanh trong ngày, nhắn mình nhé.', reported_at: day(2) },
  { id: '01a2cb00-0000-7000-8000-000000000013', reason: 'harassment', note: 'Người này gửi nhiều lần rồi.', kind: 'question', body: 'Sao bạn lúc nào cũng khó ưa vậy?', reported_at: day(0) },
]

const json = (body: unknown, status = 200) => Response.json(body, { status })
const fail = (status: number, code: ErrorCode, message: string) => json({ error: { code, message } }, status)
const none = () => new Response(null, { status: 204 })

export async function mockFetch(request: Request): Promise<Response> {
  await new Promise((r) => setTimeout(r, 120))
  const url = new URL(request.url)
  const path = url.pathname.split('/api/v1')[1]
  const key = `${request.method} ${path}`
  if (key === 'PUT /me/avatar') {
    me.profile.avatar_url = URL.createObjectURL(await request.blob())
    return json(me.profile)
  }
  const text = request.method === 'GET' ? '' : await request.text()
  const body = text ? JSON.parse(text) : {}

  if (key === 'GET /config') return json({ turnstile_site_key: '', google_enabled: true, tts_enabled: qs.has('tts'), avatars_enabled: true, password_reset_enabled: true })
  if (key === 'GET /auth/username-availability') {
    const username = url.searchParams.get('username')
    return json(username === 'linh' ? { available: false, suggestion: 'linh2027' } : { available: true })
  }
  if (key === 'POST /auth/register') {
    signedIn = true
    Object.assign(me.profile, { slug: body.username, url: `https://web.4tlab.com/dear2027/u/${body.username}` })
    if (body.display_name) { me.profile.display_name = body.display_name; me.profile.onboarded = false }
    return json({ me }, 201)
  }
  if (key === 'POST /auth/login') {
    if (body.password === 'saisaisai') return fail(401, 'invalid_credentials', 'Username hoặc mật khẩu chưa đúng.')
    signedIn = true
    return json(me)
  }
  if (key === 'POST /auth/password/forgot') return none()
  if (key === 'POST /auth/password/reset') return body.token === 'het-han' ? fail(410, 'reset_link_invalid', 'Link này đã dùng rồi hoặc đã hết hạn. Bạn xin link mới nhé.') : none()
  if (key === 'POST /auth/logout') { signedIn = false; return none() }
  if (path === `/profiles/${me.profile.slug}`) return json(me.profile)
  if (path === `/profiles/${me.profile.slug}/messages`) {
    if (request.method === 'POST') return none()
    const kind = url.searchParams.get('kind')
    return json({ items: messages.filter((m) => m.kind === kind && m.visible) })
  }
  if (path.startsWith('/profiles/')) return fail(404, 'not_found', 'Không tìm thấy trang này.')

  if (!signedIn) return fail(401, 'unauthenticated', 'Bạn cần đăng nhập.')
  if (key === 'GET /me') return json(me)
  if (key === 'DELETE /me') { signedIn = false; return none() }
  if (key === 'PUT /me/username') {
    me.username = body.username
    Object.assign(me.profile, { slug: body.username, url: `https://web.4tlab.com/dear2027/u/${body.username}` })
    return json(me)
  }
  if (key === 'PUT /me/password') return body.current_password === 'saisaisai' ? fail(401, 'invalid_credentials', 'Mật khẩu chưa đúng.') : none()
  if (key === 'PATCH /me/profile') { Object.assign(me.profile, body); return json(me.profile) }
  if (key === 'DELETE /me/avatar') { delete me.profile.avatar_url; return json(me.profile) }
  if (key === 'GET /me/messages') {
    const count = (k: string) => messages.filter((m) => m.kind === k).length
    return json({
      items: messages.filter((m) => m.kind === url.searchParams.get('kind')),
      counts: { wishes: count('wish'), questions: count('question') },
    })
  }
  if (key === 'GET /admin/overview') {
    const count = (k: string) => messages.filter((m) => m.kind === k).length
    return json({
      users: 1284, wishes: count('wish'), questions: count('question'),
      reports,
    })
  }
  if (path.startsWith('/admin/reports/')) {
    reports = reports.filter((r) => r.id !== path.split('/')[3])
    return none()
  }
  const [, messageId, action] = path.match(/^\/me\/messages\/([^/]+)\/?(\w*)$/) ?? []
  const m = messages.find((x) => x.id === messageId)
  if (!m) return fail(404, 'not_found', 'Không tìm thấy tin này.')
  if (action === 'audio') {
    if (qs.get('tts') === 'cho') await new Promise(() => {})
    return fail(502, 'tts_failed', 'Chưa tạo được giọng đọc.')
  }
  if (action === 'answer') m.answer = body.answer
  else if (action === 'block') m.blocked = request.method === 'POST'
  else if (action === 'report') Object.assign(m, { reported: true, is_public: false, visible: false })
  else if (request.method === 'DELETE') { messages = messages.filter((x) => x !== m); return none() }
  else {
    m.is_public = body.is_public
    m.visible = m.is_public && (m.kind === 'wish' ? me.profile.wishes_public : me.profile.questions_public)
  }
  return json(m)
}
