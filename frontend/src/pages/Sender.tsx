import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link as RouterLink, Navigate, useNavigate, useParams } from 'react-router'
import { api, ApiError } from '../api/client'
import { useMe } from '../api/hooks'
import type { MessageKind, PublicProfile } from '../api/types'
import { Art } from '../components/Art'
import { useCaptcha } from '../components/Captcha'
import { Arrow, Heart, Home, Mask, Person, Question, Send } from '../components/icons'
import { Blank, Shell } from '../components/Shell'
import { Alert, Avatar, Field, Heading, Panel } from '../components/ui'
import { oneLine } from '../lib/util'
import NotFound from './NotFound'

const HINTS: Record<MessageKind, [string, string][]> = {
  wish: [
    ['Sức khỏe', 'Chúc bạn một năm ngủ đủ giấc và cười nhiều hơn.'],
    ['Công việc', 'Chúc bạn tìm được việc khiến mỗi sáng đều đáng dậy sớm.'],
    ['Can đảm', 'Mong bạn đủ can đảm làm điều đã hẹn mãi với mình.'],
  ],
  question: [
    ['Nhìn lại', 'Điều gì ở 2026 bạn muốn để lại phía sau?'],
    ['Ước mơ', 'Nếu 2027 chỉ làm một việc, bạn chọn việc gì?'],
    ['Bí mật', 'Điều gì về bạn mà ít ai biết?'],
  ],
}

function Preview({ sender, to, text }: { sender: string; to: string; text: string }) {
  return (
    <div className="surface flex flex-col gap-2.5 rounded-3xl p-[18px]">
      <span className="text-sm font-bold wrap-anywhere" style={{ color: 'var(--mute)' }}>{sender} gửi {to}</span>
      <p className="max-h-[104px] overflow-y-auto text-[17px] leading-normal whitespace-pre-line wrap-anywhere">{text}</p>
    </div>
  )
}

function Sign({ profile, kind, text, onSent }: { profile: PublicProfile; kind: MessageKind; text: string; onSent: (sender: string) => void }) {
  const to = profile.display_name
  const captcha = useCaptcha(true)
  const [anonymous, setAnonymous] = useState(true)
  const [from, setFrom] = useState('')
  // Send pressed before the captcha is done: wait, and send as soon as there is a token.
  const [wanted, setWanted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const ready = anonymous || from.trim() !== ''

  const { token, reset } = captcha
  useEffect(() => {
    if (!wanted || !token || busy) return
    setBusy(true)
    setError('')
    api
      .send(profile.slug, { kind, body: text.trim(), anonymous, ...(anonymous ? {} : { sender_name: from.trim() }), captcha_token: token })
      .then(() => onSent(anonymous ? 'Ẩn danh' : from.trim()))
      .catch((e: unknown) => {
        setError(e instanceof ApiError ? (Object.values(e.fields)[0] ?? e.message) : 'Có lỗi xảy ra. Bạn thử lại nhé.')
        setWanted(false)
        setBusy(false)
        reset()
      })
  }, [wanted, token, busy, profile.slug, kind, text, anonymous, from, onSent, reset])

  const option = 'surface flex min-h-[92px] flex-1 flex-col items-center justify-center gap-2 rounded-[22px] border-[3px] p-3 text-base font-extrabold'
  return (
    <section className="screen">
      <Heading title="Bạn muốn ký tên không?">Nếu chọn ẩn danh, {to} sẽ không thấy tên bạn.</Heading>
      <Art kind="goat" />
      <Panel onSubmit={() => ready && setWanted(true)}>
        <Preview sender={anonymous ? 'Ẩn danh' : from.trim() || 'Tên của bạn'} to={to} text={text} />
        <div role="radiogroup" aria-label="Cách ký tên" className="flex gap-3">
          <button type="button" role="radio" aria-checked={anonymous} onClick={() => setAnonymous(true)} className={option} style={{ borderColor: anonymous ? 'var(--acc)' : 'transparent' }}><Mask size={24} />Ẩn danh</button>
          <button type="button" role="radio" aria-checked={!anonymous} onClick={() => setAnonymous(false)} className={option} style={{ borderColor: anonymous ? 'transparent' : 'var(--acc)' }}><Person size={24} />Để tên tôi</button>
        </div>
        {!anonymous && <Field id="from" label="Tên của bạn" autoComplete="name" maxLength={24} value={from} onChange={(e) => setFrom(e.target.value)} />}
        <p className="text-sm leading-[1.45] text-pretty">
          {kind === 'question' && 'Câu hỏi có thể được một dịch vụ bên ngoài đọc thành tiếng. Tên bạn không được gửi kèm. '}
          Hệ thống giữ một mã kỹ thuật trong 30 ngày để chống quấy rối. {to} không thấy mã này.{' '}
          <RouterLink to="/rieng-tu" className="font-bold underline underline-offset-3">Quyền riêng tư</RouterLink>
        </p>
        {captcha.element}
        <Alert>{error}</Alert>
        <button type="submit" className="btn" disabled={!ready || (wanted && !captcha.failed)}>{busy ? 'Đang gửi' : wanted && !captcha.failed ? 'Đang kiểm tra' : 'Gửi đi'}<Send /></button>
      </Panel>
    </section>
  )
}

function Wall({ profile, onWish }: { profile: PublicProfile; onWish: () => void }) {
  const to = profile.display_name
  const kinds = ([['wish', profile.wishes_public], ['question', profile.questions_public]] as const).filter(([, on]) => on).map(([k]) => k)
  const [kind, setKind] = useState<MessageKind>(kinds[0] ?? 'wish')
  const box = useInfiniteQuery({
    queryKey: ['wall', profile.slug, kind],
    queryFn: ({ pageParam }) => api.publicMessages(profile.slug, kind, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (p) => p.next_cursor,
  })
  const items = box.data?.pages.flatMap((p) => p.items) ?? []
  return (
    <section className="screen screen-list">
      <Heading title={kind === 'wish' ? `Mọi người chúc ${oneLine(to)}` : `Mọi người hỏi ${oneLine(to)}`}>
        {kind === 'wish' ? `Những lời chúc ${to} chọn công khai.` : `Những câu hỏi ${to} chọn công khai.`}
      </Heading>
      {kinds.length > 1 && (
        <div className="glass flex flex-none gap-1 rounded-full p-[5px]">
          {kinds.map((k) => (
            <button key={k} type="button" aria-pressed={k === kind} onClick={() => setKind(k)} className="h-[46px] flex-1 rounded-full text-base font-bold" style={k === kind ? { background: 'var(--acc)', color: 'var(--pri-ink)' } : undefined}>{k === 'wish' ? 'Lời chúc' : 'Câu hỏi'}</button>
          ))}
        </div>
      )}
      <div className="scroll">
        {box.error && !box.data && <div className="msg"><Alert>{box.error.message}</Alert><button type="button" className="btn-outline" onClick={() => box.refetch()}>Thử lại</button></div>}
        {box.data && items.length === 0 && <div className="msg"><p className="text-[17px] leading-normal">{kind === 'wish' ? 'Chưa có lời chúc nào được công khai.' : 'Chưa có câu hỏi nào được công khai.'}</p></div>}
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3.5 min-[700px]:grid-cols-2">
          {items.map((m) => (
            <article key={m.id} className="msg">
              <span className="text-sm font-bold wrap-anywhere" style={{ color: 'var(--mute)' }}>{m.anonymous ? 'Ẩn danh' : m.sender_name}</span>
              <p className="text-[17px] leading-normal text-pretty whitespace-pre-line wrap-anywhere">{m.body}</p>
              {m.answer && <p className="rounded-2xl px-3.5 py-3 text-[15px] leading-normal wrap-anywhere" style={{ background: 'var(--ans)' }}><strong>Trả lời:</strong> {m.answer}</p>}
            </article>
          ))}
        </div>
        {box.hasNextPage && <button type="button" className="btn-text mt-2" disabled={box.isFetchingNextPage} onClick={() => box.fetchNextPage()}>Xem thêm</button>}
      </div>
      <button type="button" className="btn btn-bar flex-none" onClick={onWish}>Gửi lời chúc của bạn<Arrow /></button>
    </section>
  )
}

/** For visitors who came to look, not to send: straight to sign-up, or to their own inbox when signed in. */
function OwnProfile({ from }: { from: string }) {
  const { data: me, isPending } = useMe()
  if (isPending) return null
  return (
    <RouterLink to={me ? '/hop-thu' : '/dang-ky'} state={{ from }} className={`${me ? 'glass' : 'btn-pop'} flex h-12 items-center rounded-full px-4 text-[15px] font-extrabold whitespace-nowrap max-[359px]:px-3 max-[359px]:text-sm`}>
      {me ? 'Hộp thư' : 'Tạo profile'}<span className="whitespace-pre max-[409px]:hidden"> của tôi</span>
    </RouterLink>
  )
}

export default function Sender() {
  const { slug = '', '*': step = '' } = useParams()
  const navigate = useNavigate()
  const base = `/u/${slug}`
  const go = (s = '') => navigate(s ? `${base}/${s}` : base)
  const { data: profile, error, refetch } = useQuery({ queryKey: ['profile', slug], queryFn: () => api.profile(slug), staleTime: 60_000 })
  // The text lives only in page memory; a reload loses it.
  const [kind, setKind] = useState<MessageKind | null>(null)
  const [text, setText] = useState('')
  const [sender, setSender] = useState('')
  useEffect(() => {
    if (profile) document.title = `Gửi gì đó cho ${profile.display_name} nhé?`
  }, [profile])

  if (error) {
    if (error instanceof ApiError && error.code === 'not_found') return <NotFound profile />
    return (
      <Shell theme="night" level={1}>
        <section className="screen">
          <Heading title="Chưa mở được trang này">{error.message}</Heading>
          <Panel><button type="button" className="btn" onClick={() => refetch()}>Thử lại</button></Panel>
        </section>
      </Shell>
    )
  }
  if (!profile) return <Blank theme="night" />
  const to = profile.display_name
  const start = (k: MessageKind) => { setKind(k); setText(''); void go('gui') }

  if (step === 'loi-chuc') return <Shell theme="day" level={2} back={() => go()} fit><Wall profile={profile} onWish={() => start('wish')} /></Shell>
  if (step !== '' && !kind) return <Navigate to={base} replace />

  if (step === 'gui' && kind) {
    const ok = text.trim() !== ''
    const lead = kind === 'wish'
      ? (profile.wishes_public ? `${to} đang để lời chúc ở chế độ công khai.` : `Chỉ ${to} đọc được lời chúc của bạn.`)
      : (profile.questions_public ? `${to} có thể công khai câu hỏi kèm câu trả lời.` : `Chỉ ${to} đọc được câu hỏi của bạn.`)
    return (
      <Shell theme="night" level={2} back={() => go()} progress={{ at: 1, of: 2 }}>
        <section className="screen">
          <Heading title={kind === 'wish' ? `Bạn chúc ${oneLine(to)} điều gì?` : `Bạn muốn hỏi ${oneLine(to)} điều gì?`}>{lead}</Heading>
          <Art kind="horse" />
          <Panel gap={14} onSubmit={() => ok && go('ky-ten')}>
            <label htmlFor="msg" className="label">Nội dung</label>
            <textarea id="msg" maxLength={280} value={text} onChange={(e) => setText(e.target.value)} className="field h-[150px]! py-4! leading-normal!" />
            <div className="flex justify-between gap-3 text-sm font-medium">
              <span>Chưa biết viết gì? Chọn một gợi ý.</span>
              <span>{text.length}/280</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {HINTS[kind].map(([label, hint]) => <button key={label} type="button" onClick={() => setText(hint)} className="chip border" style={{ borderColor: 'var(--glass-line)' }}>{label}</button>)}
            </div>
            <button type="submit" className="btn" disabled={!ok}>Tiếp tục<Arrow /></button>
          </Panel>
        </section>
      </Shell>
    )
  }
  if (step === 'ky-ten' && kind) {
    if (!text.trim()) return <Navigate to={base} replace />
    return (
      <Shell theme="day" level={2} back={() => go('gui')} progress={{ at: 2, of: 2 }}>
        <Sign profile={profile} kind={kind} text={text} onSent={(name) => { setSender(name); void navigate(`${base}/da-gui`, { replace: true }) }} />
      </Shell>
    )
  }
  if (step === 'da-gui' && sender) {
    return (
      <Shell theme="day" level={2} top="float">
        <section className="screen">
          <div className="mt-[72px] min-[700px]:mt-0"><Heading title={`Đã gửi tới ${oneLine(to)}`}>Cảm ơn bạn đã mở đầu năm 2027 bằng một điều tử tế.</Heading></div>
          <Art kind="goat" />
          <Panel gap={12}>
            <Preview sender={sender} to={to} text={text} />
            <button type="button" className="btn" onClick={() => navigate('/dang-ky')}>Tạo hộp thư của tôi<Arrow /></button>
            <button type="button" className="btn-text" onClick={() => { setText(''); setSender(''); void go() }}>Gửi thêm một điều nữa</button>
          </Panel>
        </section>
      </Shell>
    )
  }
  if (step !== '') return <Navigate to={base} replace />

  const choice = 'glass flex min-h-[104px] w-full items-center gap-[18px] rounded-[30px] px-5 py-[18px] text-left'
  const top = (
    <div className="flex flex-none items-center gap-2.5 max-[359px]:-mr-2 max-[359px]:gap-2">
      <RouterLink to="/" aria-label="Về trang chủ" title="Về trang chủ" className="glass round"><Home size={22} /></RouterLink>
      <OwnProfile from={base} />
    </div>
  )
  const icon = 'surface flex size-14 flex-none items-center justify-center rounded-[20px]'
  return (
    <Shell theme="night" level={1} hero start={top}>
      <section className="screen">
        <div className="flex flex-col gap-[18px]">
          <Avatar name={to} color={profile.avatar_color} src={profile.avatar_url} />
          <Heading title={`Gửi gì đó cho ${oneLine(to)} nhé?`}>{profile.greeting && `“${profile.greeting}”`}</Heading>
        </div>
        <Art kind="horse" />
        <div className="flex flex-col gap-3.5">
          <button type="button" className={choice} onClick={() => start('wish')}>
            <span className={icon} style={{ color: 'var(--acc)' }}><Heart size={26} /></span>
            <span className="flex flex-col gap-1"><strong className="text-xl">Gửi lời chúc</strong><span className="text-[15px] leading-[1.4]">Một điều tốt đẹp cho năm 2027</span></span>
          </button>
          <button type="button" className={choice} onClick={() => start('question')}>
            <span className={icon} style={{ color: 'var(--acc)' }}><Question size={26} /></span>
            <span className="flex flex-col gap-1"><strong className="text-xl">Đặt câu hỏi</strong><span className="text-[15px] leading-[1.4]">Điều bạn luôn muốn hỏi</span></span>
          </button>
          {(profile.wishes_public || profile.questions_public) && (
            <button type="button" className="btn-text" onClick={() => go('loi-chuc')}>{profile.wishes_public ? 'Xem lời chúc công khai' : 'Xem câu hỏi công khai'}</button>
          )}
        </div>
      </section>
    </Shell>
  )
}
