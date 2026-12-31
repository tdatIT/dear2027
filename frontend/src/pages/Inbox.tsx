import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { api, ApiError } from '../api/client'
import { useCache, useInbox } from '../api/hooks'
import type { InboxMessage, Me, ReportReason } from '../api/types'
import { CopyLink } from '../components/CopyLink'
import { More, Play } from '../components/icons'
import { Shell } from '../components/Shell'
import { Alert, Avatar, Sheet } from '../components/ui'
import { unlockAudio } from '../lib/reader'

const REASONS: [ReportReason, string][] = [
  ['harassment', 'Quấy rối, xúc phạm'],
  ['threat', 'Đe dọa'],
  ['sexual', 'Nội dung tình dục'],
  ['spam', 'Quảng cáo, lừa đảo'],
  ['other', 'Lý do khác'],
]

function Actions({ m, onEdit, onClose }: { m: InboxMessage; onEdit: () => void; onClose: () => void }) {
  const cache = useCache()
  const [view, setView] = useState<'menu' | 'report' | 'delete'>('menu')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await work()
      onClose()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Có lỗi xảy ra. Bạn thử lại nhé.')
      setBusy(false)
    }
  }
  const row = 'btn-outline w-full'
  return (
    <Sheet title={view === 'report' ? 'Báo cáo vì lý do gì?' : view === 'delete' ? 'Xóa tin này?' : 'Tùy chọn cho tin này'} onClose={onClose}>
      {view === 'menu' && (
        <>
          {m.answer && <button type="button" className={row} onClick={() => { onEdit(); onClose() }}>Sửa câu trả lời</button>}
          {m.blocked ? (
            <button type="button" className={row} disabled={busy} onClick={() => run(async () => cache.putMessage(await api.unblock(m.id)))}>Bỏ chặn người gửi</button>
          ) : (
            <button type="button" className={row} disabled={busy} onClick={() => run(async () => cache.putMessage(await api.block(m.id)))}>Chặn người gửi</button>
          )}
          {!m.reported && <button type="button" className={row} onClick={() => setView('report')}>Báo cáo tin</button>}
          <button type="button" className={row} onClick={() => setView('delete')}>Xóa tin</button>
        </>
      )}
      {view === 'report' && (
        <>
          <p className="text-[15px] leading-normal">Tin bị báo cáo sẽ không hiện công khai nữa.</p>
          {REASONS.map(([reason, label]) => (
            <button key={reason} type="button" className={row} disabled={busy} onClick={() => run(async () => cache.putMessage(await api.report(m.id, reason)))}>{label}</button>
          ))}
        </>
      )}
      {view === 'delete' && (
        <>
          <p className="text-[15px] leading-normal">Tin và câu trả lời của bạn sẽ bị xóa hẳn, không lấy lại được.</p>
          <button type="button" className="btn" disabled={busy} onClick={() => run(async () => { await api.remove(m.id); cache.dropMessage(m) })}>Xóa tin</button>
        </>
      )}
      <Alert>{error}</Alert>
      <button type="button" className="min-h-12 text-base font-bold" onClick={onClose}>Đóng</button>
    </Sheet>
  )
}

function Card({ m, replying, onReply }: { m: InboxMessage; replying: boolean; onReply: (id: string | null) => void }) {
  const go = useNavigate()
  const cache = useCache()
  const ref = useRef<HTMLElement>(null)
  const [text, setText] = useState(m.answer ?? '')
  const [menu, setMenu] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (replying) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [replying])

  const act = async (work: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await work()
      return true
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Có lỗi xảy ra. Bạn thử lại nhé.')
      return false
    } finally {
      setBusy(false)
    }
  }
  const toggle = () => act(async () => cache.putMessage(await api.setPublic(m.id, !m.is_public)))
  const send = async () => {
    const answer = text.trim()
    if (!answer || busy) return
    if (await act(async () => cache.putMessage(await api.answer(m.id, answer)))) {
      onReply(null)
      void go(`/hop-thu/anh/${m.id}`)
    }
  }
  return (
    <article ref={ref} className="msg">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-bold wrap-anywhere" style={{ color: 'var(--mute)' }}>
          {m.anonymous ? 'Ẩn danh' : m.sender_name}{m.blocked && ' · Đã chặn'}
        </span>
        <button type="button" aria-label="Tùy chọn cho tin này" onClick={() => setMenu(true)} className="-my-3 -mr-2 flex size-11 flex-none items-center justify-center rounded-full"><More /></button>
      </div>
      <p className="text-[17px] leading-normal text-pretty whitespace-pre-line wrap-anywhere">{m.body}</p>
      {m.answer && !replying && (
        <p className="rounded-2xl px-3.5 py-3 text-[15px] leading-normal wrap-anywhere" style={{ background: 'var(--ans)' }}><strong>Trả lời:</strong> {m.answer}</p>
      )}
      {replying && (
        <form id={`f-${m.id}`} className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); void send() }}>
          <label htmlFor={`r-${m.id}`} className="text-sm font-bold">Câu trả lời của bạn</label>
          <input id={`r-${m.id}`} type="text" maxLength={90} autoFocus autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} className="field h-[50px]! text-base!" />
        </form>
      )}
      <Alert>{error}</Alert>
      <div className="flex flex-wrap gap-2">
        {m.reported ? (
          <span className="chip flex items-center" style={{ background: 'var(--priv-bg)', color: 'var(--priv-ink)' }}>Đã báo cáo</span>
        ) : (
          <button type="button" aria-pressed={m.is_public} disabled={busy} onClick={toggle} className="chip" style={m.is_public ? { background: 'var(--pub-bg)', color: 'var(--pub-ink)' } : { background: 'var(--priv-bg)', color: 'var(--priv-ink)' }}>
            {m.visible ? 'Đang công khai' : m.is_public ? 'Đã cho hiện' : 'Chỉ mình bạn'}
          </button>
        )}
        {m.kind === 'question' && (replying ? (
          <button type="submit" form={`f-${m.id}`} disabled={busy || !text.trim()} className="chip surface border disabled:opacity-50" style={{ borderColor: 'var(--acc)', color: 'var(--acc)' }}>Gửi trả lời</button>
        ) : !m.answer ? (
          <button type="button" onClick={() => { setText(''); onReply(m.id) }} className="chip surface border" style={{ borderColor: 'var(--acc)', color: 'var(--acc)' }}>Trả lời</button>
        ) : (
          <button type="button" onClick={() => go(`/hop-thu/anh/${m.id}`)} className="chip" style={{ background: 'var(--acc)', color: 'var(--pri-ink)' }}>Tạo ảnh</button>
        ))}
      </div>
      {menu && <Actions m={m} onEdit={() => { setText(m.answer ?? ''); onReply(m.id) }} onClose={() => setMenu(false)} />}
    </article>
  )
}

export default function Inbox({ me }: { me: Me }) {
  const go = useNavigate()
  const [params, setParams] = useSearchParams()
  const kind = params.get('tab') === 'q' ? 'question' : 'wish'
  const target = params.get('tin')
  const wishes = useInbox('wish')
  const questions = useInbox('question')
  const box = kind === 'wish' ? wishes : questions
  const items = box.data?.pages.flatMap((p) => p.items) ?? []
  const counts = (box.data ?? wishes.data ?? questions.data)?.pages[0].counts
  const [replying, setReplying] = useState<string | null>(null)
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = box

  // Đến từ chế độ nghe: tải thêm cho tới khi thấy câu cần trả lời.
  const found = target ? items.find((m) => m.id === target) : undefined
  useEffect(() => {
    if (!target) return
    if (found) {
      if (!found.answer) setReplying(found.id)
      setParams({ tab: 'q' }, { replace: true })
    } else if (hasNextPage && !isFetchingNextPage) void fetchNextPage()
  }, [target, found, hasNextPage, isFetchingNextPage, fetchNextPage, setParams])

  const more = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = more.current
    if (!el || !hasNextPage) return
    const seen = new IntersectionObserver(([e]) => e.isIntersecting && !isFetchingNextPage && void fetchNextPage(), { rootMargin: '400px' })
    seen.observe(el)
    return () => seen.disconnect()
  }, [hasNextPage, isFetchingNextPage, fetchNextPage])

  const switchOn = kind === 'wish' ? me.profile.wishes_public : me.profile.questions_public
  const waiting = !switchOn && items.some((m) => m.is_public)
  const nQuestions = counts?.questions ?? 0
  return (
    <Shell theme="day" level={2} top="none" fit>
      {(controls) => (
        <section className="screen screen-list gap-5! min-[700px]:gap-7!">
          <div className="relative z-10 flex items-center justify-between gap-2.5">
            <h1 className="flex-1 leading-normal font-extrabold tracking-[-.02em] whitespace-nowrap max-[370px]:text-[26px]!" style={{ fontSize: 'var(--h1)' }}>Hộp thư</h1>
            {controls}
            <button type="button" aria-label="Cài đặt" title="Cài đặt" onClick={() => go('/cai-dat')} className="flex-none rounded-full"><Avatar name={me.profile.display_name} color={me.profile.avatar_color} src={me.profile.avatar_url} /></button>
          </div>
          {nQuestions > 0 && (
            <button type="button" className="glass flex w-full flex-none items-center gap-3.5 rounded-[26px] py-3 pr-[18px] pl-3 text-left" onClick={() => { unlockAudio(); void go('/hop-thu/nghe', { state: { autoplay: true } }) }}>
              <span className="round" style={{ background: 'var(--pri)', color: 'var(--pri-ink)' }}><Play /></span>
              <span className="flex flex-col gap-0.5">
                <strong className="text-[17px] leading-normal">Nghe {nQuestions} câu hỏi</strong>
                <span className="text-sm leading-[1.4]">Bạn không cần nhìn màn hình</span>
              </span>
            </button>
          )}
          <div className="glass flex flex-none gap-1 rounded-full p-[5px]">
            {([['wish', 'Lời chúc', counts?.wishes], ['question', 'Câu hỏi', counts?.questions]] as const).map(([k, label, n]) => (
              <button
                key={k}
                type="button"
                aria-pressed={k === kind}
                onClick={() => { setReplying(null); setParams(k === 'question' ? { tab: 'q' } : {}, { replace: true }) }}
                className="h-[46px] flex-1 rounded-full text-base font-bold"
                style={k === kind ? { background: 'var(--acc)', color: 'var(--pri-ink)' } : undefined}
              >{label}{n === undefined ? '' : ` (${n})`}</button>
            ))}
          </div>
          <div className="scroll">
            {waiting && (
              <p className="mb-3.5 px-3 pt-1 text-[15px] leading-normal">
                Bạn đang tắt công khai {kind === 'wish' ? 'lời chúc' : 'câu hỏi'}, nên chưa ai thấy các tin bạn cho hiện.{' '}
                <button type="button" className="font-extrabold underline underline-offset-3" onClick={() => go('/cai-dat')}>Mở cài đặt</button>
              </p>
            )}
            {box.error && !box.data && (
              <div className="msg"><Alert>{box.error.message}</Alert><button type="button" className="btn-outline" onClick={() => box.refetch()}>Thử lại</button></div>
            )}
            {box.data && items.length === 0 && (
              <div className="msg">
                <strong className="text-[17px]">{kind === 'wish' ? 'Chưa có lời chúc nào' : 'Chưa có câu hỏi nào'}</strong>
                <p className="text-[15px] leading-normal">Gửi link cho bạn bè để nhận {kind === 'wish' ? 'lời chúc' : 'câu hỏi'} đầu tiên nhé.</p>
              </div>
            )}
            <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3.5 min-[700px]:grid-cols-2">
              {items.map((m) => <Card key={m.id} m={m} replying={replying === m.id} onReply={setReplying} />)}
            </div>
            <div ref={more} />
            {isFetchingNextPage && <p role="status" className="py-4 text-center text-sm">Đang tải thêm</p>}
          </div>
          <CopyLink profile={me.profile} className="btn-bar" />
        </section>
      )}
    </Shell>
  )
}
