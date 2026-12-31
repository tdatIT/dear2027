import { useEffect, useRef, useState } from 'react'
import type { Profile } from '../api/types'
import { goat } from '../art/zodiac'
import { drawCardImage, INVITE } from '../lib/shareImage'
import { copyText, download, inAppBrowser, showUrl } from '../lib/util'
import { Check, Download, Link } from './icons'
import { Alert, Avatar } from './ui'

const GOAT = goat('#F7C64F', '#B5121B')

/** The screen flashes like a camera, then the card shrinks to the middle. It must be a dialog: a frosted card traps every fixed element inside it. */
function CopiedCard({ profile, onClose }: { profile: Profile; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current
    if (el && !el.open) el.showModal()
  }, [])
  const [blob, setBlob] = useState<Blob | null>(null)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const [holdUrl, setHoldUrl] = useState('')
  // Drawn in advance so that a click downloads at once, and only after the card has appeared so that the motion stays smooth.
  useEffect(() => {
    let live = true
    const timer = setTimeout(async () => {
      try {
        const canvas = document.createElement('canvas')
        await drawCardImage(canvas, profile)
        const png = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'))
        if (!png) throw new Error('toBlob')
        if (live) setBlob(png)
      } catch {
        if (live) setError('Chưa vẽ được ảnh. Bạn đóng thiệp rồi thử lại nhé.')
      }
    }, 900)
    return () => { live = false; clearTimeout(timer) }
  }, [profile])
  useEffect(() => () => { if (holdUrl) URL.revokeObjectURL(holdUrl) }, [holdUrl])
  // In-app browsers often ignore downloads: show the image to press, hold and save.
  const save = () => {
    if (!blob) return
    if (inAppBrowser()) return setHoldUrl(URL.createObjectURL(blob))
    download(blob, 'dear2027-thiep.png')
    setSaved(true)
  }
  const close = () => ref.current?.close()
  return (
    <dialog ref={ref} aria-label="Đã sao chép link" onClose={onClose} className="m-0 h-dvh max-h-none w-screen max-w-none overflow-x-hidden bg-transparent backdrop:bg-black/70 backdrop:backdrop-blur-md">
      <div className="flex min-h-full flex-col items-center justify-center gap-7 p-6 [@media(max-height:499px)]:flex-row" style={{ color: '#FFFFFF' }} onClick={(e) => e.target === e.currentTarget && close()}>
        {holdUrl ? (
          <img src={holdUrl} alt="Thiệp có link của bạn" className="max-h-[72dvh] max-w-full flex-none rounded-[28px] object-contain" />
        ) : <div className="shot w-full max-w-[300px] flex-none rounded-[34px] bg-white p-2.5 min-[700px]:max-w-[380px]">
          <div className="flex flex-col gap-4 overflow-hidden rounded-[26px] p-5" style={{ background: '#B5121B', color: '#FFF3CF' }}>
            <div className="flex items-center gap-3">
              <Avatar name={profile.display_name} color={profile.avatar_color} src={profile.avatar_url} />
              <strong className="min-w-0 flex-1 text-xl leading-tight font-extrabold wrap-anywhere">{profile.display_name}</strong>
              <span className="self-start text-[17px] font-black">2027</span>
            </div>
            <p className="text-[22px] leading-[1.25] font-black text-balance min-[700px]:text-[27px]">{INVITE}</p>
            <svg aria-hidden="true" viewBox="-16 0 350 300" className="-mb-2 w-full [@media(max-height:499px)]:hidden" dangerouslySetInnerHTML={{ __html: GOAT }} />
            <span className="rounded-[18px] px-4 py-3 text-center text-[15px] font-extrabold wrap-anywhere select-all" style={{ background: '#FFF3CF', color: '#8A0F16' }}>{showUrl(profile.url)}</span>
          </div>
        </div>}
        <div className="shot-note flex w-full max-w-[300px] flex-none flex-col items-center gap-4 min-[700px]:max-w-[380px]">
          <p role="status" className="flex items-center gap-2 text-[17px] font-extrabold">{holdUrl ? 'Nhấn giữ vào ảnh, rồi chọn lưu ảnh.' : <><Check />Đã sao chép link</>}</p>
          <Alert>{error}</Alert>
          <div className="flex w-full gap-3">
            {!holdUrl && <button type="button" className="btn" disabled={!blob} onClick={save}>{saved ? 'Đã tải' : 'Tải ảnh'}<Download /></button>}
            <button type="button" className="btn btn-surface" onClick={close}>Xong</button>
          </div>
        </div>
      </div>
      <div aria-hidden="true" className="flash" />
    </dialog>
  )
}

export function CopyLink({ profile, className = '' }: { profile: Profile; className?: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle')
  const [card, setCard] = useState(false)
  const copy = async () => {
    const ok = await copyText(profile.url)
    setState(ok ? 'done' : 'failed')
    setCard(ok)
  }
  return (
    <>
      <button type="button" className={`btn flex-none ${className}`} onClick={copy}>
        {state === 'done' ? 'Đã sao chép link' : 'Sao chép link'}<Link />
      </button>
      {state === 'failed' && <Alert>Trình duyệt này không cho sao chép. Link của bạn: <span className="break-all select-all">{profile.url}</span></Alert>}
      {card && <CopiedCard profile={profile} onClose={() => setCard(false)} />}
    </>
  )
}
