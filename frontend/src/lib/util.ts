import type { AvatarColor, ReportReason } from '../api/types'

export const COLORS: Record<AvatarColor, { bg: string; ink: string; label: string }> = {
  gold: { bg: '#F7C64F', ink: '#3B0A0F', label: 'Vàng kim' },
  coral: { bg: '#D9443A', ink: '#3B0A0F', label: 'Đỏ hồng' },
  jade: { bg: '#5FB89A', ink: '#3B0A0F', label: 'Xanh ngọc' },
  red: { bg: '#B5121B', ink: '#FFFFFF', label: 'Đỏ son' },
}

export const REASONS: Record<ReportReason, string> = {
  harassment: 'Quấy rối, xúc phạm',
  threat: 'Đe dọa',
  sexual: 'Nội dung tình dục',
  spam: 'Quảng cáo, lừa đảo',
  other: 'Lý do khác',
}

export const initial = (name: string) => [...(name.trim().split(/\s+/).pop() || 'B')][0].toUpperCase()
export const usernameOk = (s: string) => /^[a-z0-9_][a-z0-9._]{1,47}[a-z0-9_]$/.test(s)
export const passwordOk = (s: string) => [...s].length >= 8
export const emailOk = (s: string) => s.length <= 254 && /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(s)
export const showUrl = (url: string) => url.replace(/^https?:\/\//, '')

/** A browser inside another app: Google refuses sign-in there, and many devices cannot save images. */
export function inAppBrowser(ua = navigator.userAgent): boolean {
  if (/FBAN|FBAV|FB_IAB|Instagram|Zalo|Line\/|MicroMessenger|TikTok|musical_ly|BytedanceWebview|Snapchat|Twitter|Threads|Barcelona/i.test(ua)) return true
  if (/; wv\)/.test(ua)) return true
  return /iPhone|iPad|iPod/.test(ua) && /AppleWebKit/.test(ua) && !/Safari\//.test(ua)
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // In-app browsers often block the clipboard API, so try the old way.
    const el = document.createElement('textarea')
    el.value = text
    el.readOnly = true
    el.style.cssText = 'position:fixed;top:0;opacity:0'
    document.body.append(el)
    el.select()
    let ok = false
    try {
      ok = document.execCommand('copy')
    } catch {
      ok = false
    }
    el.remove()
    return ok
  }
}

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** Keeps a short name on one line in a heading. */
export const oneLine = (name: string) => (name.length <= 14 ? name.replaceAll(' ', '\u00a0') : name)

export const IN_APP_NOTE = 'Muốn dùng Google, bạn mở trang này bằng Safari hoặc Chrome nhé. Google không cho đăng nhập khi trang mở bên trong app khác.'

export const GOOGLE_ERRORS: Record<string, string> = {
  google_cancelled: 'Bạn đã dừng ở bước Google. Bạn thử lại lúc nào cũng được.',
  google_failed: 'Chưa đăng nhập được bằng Google. Bạn thử lại nhé.',
  google_unavailable: 'Đăng nhập bằng Google đang tạm tắt. Bạn dùng username nhé.',
  google_mismatch: 'Tài khoản Google vừa chọn không phải tài khoản của hộp thư này.',
  rate_limited: 'Bạn đã thử nhiều lần. Bạn đợi vài phút rồi thử lại nhé.',
}
