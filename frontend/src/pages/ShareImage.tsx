import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useAllQuestions, useInbox } from '../api/hooks'
import type { Me } from '../api/types'
import { Send } from '../components/icons'
import { Blank, Shell } from '../components/Shell'
import { Alert, Heading, Panel, Swatch } from '../components/ui'
import { drawShareImage, SHARE_THEMES } from '../lib/shareImage'
import { download, inAppBrowser, showUrl } from '../lib/util'

const FILE = 'dear2027.png'

export default function ShareImage({ me }: { me: Me }) {
  const go = useNavigate()
  const { id } = useParams()
  const inbox = useInbox('question')
  const cached = inbox.data?.pages.flatMap((p) => p.items).find((m) => m.id === id)
  const all = useAllQuestions()
  const m = cached ?? all.data?.find((x) => x.id === id)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [pick, setPick] = useState(0)
  const [showName, setShowName] = useState(false)
  const [blob, setBlob] = useState<Blob | null>(null)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [shared, setShared] = useState(false)
  const [holdUrl, setHoldUrl] = useState('')

  const theme = SHARE_THEMES[pick]
  const from = m && !m.anonymous && showName ? `${m.sender_name} hỏi` : 'Có người hỏi'
  const { display_name: name, url } = me.profile
  const question = m?.body
  const answer = m?.answer
  useEffect(() => {
    if (!question || !answer) return
    let live = true
    const work = document.createElement('canvas')
    drawShareImage(work, { name, from, question, answer, link: showUrl(url), theme })
      .then(() => new Promise<Blob | null>((r) => work.toBlob(r, 'image/png')))
      .then((b) => {
        const view = canvas.current
        if (!live || !view || !b) return
        view.width = work.width
        view.height = work.height
        view.getContext('2d')!.drawImage(work, 0, 0)
        setBlob(b)
        setSaved(false)
        setShared(false)
      })
      .catch(() => live && setError('Chưa vẽ được ảnh. Bạn thử tải lại trang nhé.'))
    return () => { live = false }
  }, [name, from, question, answer, url, theme])
  useEffect(() => () => { if (holdUrl) URL.revokeObjectURL(holdUrl) }, [holdUrl])

  const back = () => go('/hop-thu?tab=q')
  if (!m && (all.isPending || inbox.isPending)) return <Blank />
  if (!m?.answer)
    return (
      <Shell theme="day" back={back}>
        <section className="screen">
          <Heading title={m ? 'Bạn chưa trả lời câu này' : 'Không tìm thấy câu hỏi này'} />
          <Panel><button type="button" className="btn" onClick={back}>Về hộp thư</button></Panel>
        </section>
      </Shell>
    )

  // In-app browsers often ignore downloads: show the image to press, hold and save.
  const save = () => {
    if (!blob) return
    if (inAppBrowser()) return setHoldUrl(URL.createObjectURL(blob))
    download(blob, FILE)
    setSaved(true)
  }
  const share = async () => {
    if (!blob) return
    const files = [new File([blob], FILE, { type: 'image/png' })]
    if (!navigator.canShare?.({ files })) return save()
    try {
      await navigator.share({ files })
      setShared(true)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') save()
    }
  }
  return (
    <Shell theme="day" level={2} back={back} fit>
      <section className="screen gap-4!">
        <h1 className="leading-[1.2] font-extrabold" style={{ fontSize: 'var(--h2)' }}>Khoe câu trả lời của bạn</h1>
        <div className="flex min-h-0 flex-1 justify-center max-[599px]:min-h-0 min-[700px]:h-[720px] min-[700px]:flex-initial">
          {holdUrl ? (
            <img src={holdUrl} alt="Ảnh chia sẻ câu trả lời" className="aspect-9/16 h-full rounded-[28px] object-contain" />
          ) : (
            <canvas ref={canvas} role="img" aria-label={`Ảnh chia sẻ câu trả lời: ${m.answer}`} className="aspect-9/16 h-full max-w-full rounded-[28px] object-contain" style={{ background: theme.bg, boxShadow: '0 18px 40px rgba(50,8,10,.28)' }} />
          )}
        </div>
        {holdUrl && <p role="status" className="text-center text-[15px]">Nhấn giữ vào ảnh, rồi chọn lưu ảnh.</p>}
        <div className="surface flex items-center justify-center gap-3 self-center rounded-full px-4 py-0.5">
          <div role="group" aria-label="Màu nền ảnh" className="flex gap-2">
            {SHARE_THEMES.map((t, i) => <Swatch key={t.bg} bg={t.bg} label={t.label} outlined on={i === pick} onPick={() => { setHoldUrl(''); setPick(i) }} />)}
          </div>
          {!m.anonymous && (
            <button type="button" role="switch" aria-checked={showName} onClick={() => { setHoldUrl(''); setShowName(!showName) }} className="h-11 text-[15px] font-bold">{showName ? 'Ẩn tên người hỏi' : 'Hiện tên người hỏi'}</button>
          )}
        </div>
        <Alert>{error}</Alert>
        <div className="flex gap-3">
          <button type="button" className="btn btn-surface" disabled={!blob} onClick={save}>{saved ? 'Đã lưu' : 'Lưu ảnh'}</button>
          <button type="button" className="btn btn-bar" disabled={!blob} onClick={share}>{shared ? 'Đã chia sẻ' : 'Chia sẻ'}<Send /></button>
        </div>
      </section>
    </Shell>
  )
}
