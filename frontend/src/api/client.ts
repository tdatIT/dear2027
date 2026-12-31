import createClient from 'openapi-fetch'
import type { paths } from './schema'
import type { ApiErrorBody, ErrorCode } from './types'

export const API_BASE = `${import.meta.env.BASE_URL}api/v1`

export class ApiError extends Error {
  code: ErrorCode | 'network'
  fields: Record<string, string>
  retryAfter?: number
  constructor(body: Omit<ApiErrorBody, 'code'> & { code: ErrorCode | 'network' }) {
    super(body.message)
    this.code = body.code
    this.fields = body.fields ?? {}
    this.retryAfter = body.retry_after
  }
}

const network = () => new ApiError({ code: 'network', message: 'Chưa kết nối được. Bạn kiểm tra mạng rồi thử lại nhé.' })
const unknown = () => new ApiError({ code: 'internal', message: 'Có lỗi ở máy chủ. Bạn thử lại sau ít phút nhé.' })

const client = createClient<paths>({
  baseUrl: API_BASE,
  credentials: 'same-origin',
  fetch: async (request: Request) => {
    if (import.meta.env.MODE === 'mock') return (await import('./mock')).mockFetch(request)
    return fetch(request)
  },
})

/** Returns the data, or throws an ApiError whose Vietnamese message can be shown as it is. */
async function run<T>(call: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  let result
  try {
    result = await call
  } catch {
    throw network()
  }
  if (result.response.ok) return result.data as T
  const body = (result.error as { error?: ApiErrorBody } | undefined)?.error
  throw body?.code && body.message ? new ApiError(body) : unknown()
}

export const api = {
  config: () => run(client.GET('/config')),
  me: () => run(client.GET('/me')),
  checkUsername: (username: string) =>
    run(client.GET('/auth/username-availability', { params: { query: { username } } })),
  register: (body: { username: string; email: string; password: string; display_name: string; captcha_token: string }) =>
    run(client.POST('/auth/register', { body })),
  login: (body: { username: string; password: string }) => run(client.POST('/auth/login', { body })),
  logout: () => run(client.POST('/auth/logout')),
  chooseUsername: (username: string) => run(client.PUT('/me/username', { body: { username } })),
  updateProfile: (body: paths['/me/profile']['patch']['requestBody']['content']['application/json']) =>
    run(client.PATCH('/me/profile', { body })),
  uploadAvatar: (picture: Blob) =>
    run(client.PUT('/me/avatar', {
      // The types generated from openapi.yaml treat binary data as a string.
      body: picture as unknown as string,
      bodySerializer: (b) => b,
      headers: { 'Content-Type': picture.type },
    })),
  removeAvatar: () => run(client.DELETE('/me/avatar')),
  deleteMe: (body: { password?: string }) => run(client.DELETE('/me', { body })),
  inbox: (kind: 'wish' | 'question', cursor?: string, limit = 20) =>
    run(client.GET('/me/messages', { params: { query: { kind, cursor, limit } } })),
  setPublic: (id: string, is_public: boolean) =>
    run(client.PATCH('/me/messages/{id}', { params: { path: { id } }, body: { is_public } })),
  remove: (id: string) => run(client.DELETE('/me/messages/{id}', { params: { path: { id } } })),
  answer: (id: string, answer: string) =>
    run(client.PUT('/me/messages/{id}/answer', { params: { path: { id } }, body: { answer } })),
  block: (id: string) => run(client.POST('/me/messages/{id}/block', { params: { path: { id } } })),
  unblock: (id: string) => run(client.DELETE('/me/messages/{id}/block', { params: { path: { id } } })),
  report: (id: string, reason: 'harassment' | 'threat' | 'sexual' | 'spam' | 'other') =>
    run(client.POST('/me/messages/{id}/report', { params: { path: { id } }, body: { reason } })),
  audio: (id: string) => run(client.POST('/me/messages/{id}/audio', { params: { path: { id } } })),
  adminOverview: () => run(client.GET('/admin/overview')),
  dismissReport: (id: string) => run(client.POST('/admin/reports/{id}/dismiss', { params: { path: { id } } })),
  removeReported: (id: string) => run(client.DELETE('/admin/reports/{id}/message', { params: { path: { id } } })),
  profile: (slug: string) => run(client.GET('/profiles/{slug}', { params: { path: { slug } } })),
  publicMessages: (slug: string, kind: 'wish' | 'question', cursor?: string) =>
    run(client.GET('/profiles/{slug}/messages', { params: { path: { slug }, query: { kind, cursor } } })),
  send: (
    slug: string,
    body: {
      kind: 'wish' | 'question'
      body: string
      anonymous: boolean
      sender_name?: string
      captcha_token: string
    },
  ) => run(client.POST('/profiles/{slug}/messages', { params: { path: { slug } }, body })),
}

/** Google needs a full page change, not fetch. */
export const googleUrl = (intent?: 'delete') => `${API_BASE}/auth/google${intent ? `?intent=${intent}` : ''}`
