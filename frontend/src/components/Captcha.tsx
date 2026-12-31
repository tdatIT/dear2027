import { useCallback, useEffect, useRef, useState } from 'react'
import { useConfig } from '../api/hooks'
import { Check } from './icons'
import { Alert } from './ui'

interface Turnstile {
  render(el: HTMLElement, options: Record<string, unknown>): string
  reset(id: string): void
  remove(id: string): void
}
declare global {
  interface Window {
    turnstile?: Turnstile
  }
}

let loading: Promise<Turnstile> | null = null
function loadTurnstile(): Promise<Turnstile> {
  loading ??= new Promise<Turnstile>((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    s.async = true
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('turnstile')))
    s.onerror = () => reject(new Error('turnstile'))
    document.head.append(s)
  }).catch((e) => {
    loading = null
    throw e
  })
  return loading
}

/**
 * Turnstile captcha. `quiet` shows it only when Cloudflare needs a click.
 * Each token works once, so call `reset` after every failed submit.
 */
export function useCaptcha(quiet = false) {
  const { data: config, isError, refetch } = useConfig()
  const [token, setToken] = useState('')
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [box, setBox] = useState<HTMLDivElement | null>(null)
  const widget = useRef<string | null>(null)
  const key = config?.turnstile_site_key

  useEffect(() => {
    if (!key || !box) return
    let gone = false
    loadTurnstile().then(
      (t) => {
        if (gone) return
        widget.current = t.render(box, {
          sitekey: key,
          size: 'flexible',
          language: 'vi',
          theme: document.documentElement.dataset.theme === 'day' ? 'light' : 'dark',
          appearance: quiet ? 'interaction-only' : 'always',
          callback: (value: string) => { setFailed(false); setToken(value) },
          'expired-callback': () => setToken(''),
          'error-callback': () => { setToken(''); setFailed(true) },
        })
      },
      () => !gone && setFailed(true),
    )
    return () => {
      gone = true
      if (widget.current) window.turnstile?.remove(widget.current)
      widget.current = null
      setToken('')
    }
  }, [key, box, quiet, attempt])

  const reset = useCallback(() => {
    setToken('')
    if (widget.current) window.turnstile?.reset(widget.current)
  }, [])

  // Captcha is off on the dev backend: show the checkbox from the design.
  const off = config !== undefined && !key
  const on = token !== ''
  const element = off ? (
    quiet ? null : (
      <button type="button" role="checkbox" aria-checked={on} onClick={() => setToken(on ? '' : 'dev')} className="surface flex min-h-16 w-full items-center gap-3.5 rounded-[18px] border px-[18px] text-left text-base font-bold" style={{ borderColor: 'var(--line)' }}>
        <span className="flex size-[30px] flex-none items-center justify-center rounded-[10px] border-2" style={{ borderColor: 'var(--acc)', background: on ? 'var(--acc)' : 'transparent', color: 'var(--pri-ink)' }}>
          {on && <Check />}
        </span>
        Tôi không phải robot
      </button>
    )
  ) : (
    <>
      <div ref={setBox} className={quiet ? '' : 'min-h-[65px]'} />
      {(failed || isError) && (
        <Alert>
          Chưa kiểm tra được robot. Bạn xem lại mạng rồi{' '}
          <button type="button" className="font-extrabold underline underline-offset-3" onClick={() => { setFailed(false); if (isError) void refetch(); setAttempt(attempt + 1) }}>thử lại</button> nhé.
        </Alert>
      )}
    </>
  )
  return { token: off && quiet ? 'dev' : token, element, reset, failed: failed || isError }
}
