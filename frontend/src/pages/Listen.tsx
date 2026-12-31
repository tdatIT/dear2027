import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { useAllQuestions, useConfig } from '../api/hooks'
import { Art } from '../components/Art'
import { Next, Pause, Play, Prev, Retry, Spinner } from '../components/icons'
import { Blank, Shell } from '../components/Shell'
import { Alert, Heading, Panel } from '../components/ui'
import { unlockAudio, useReader } from '../lib/reader'

const EMPTY: never[] = []

export default function Listen() {
  const go = useNavigate()
  const autoplay = (useLocation().state as { autoplay?: boolean } | null)?.autoplay === true
  const { data: config, isPending: noConfig } = useConfig()
  const { data, isPending, error: loadError, refetch } = useAllQuestions()
  const questions = data ?? EMPTY
  const r = useReader(questions, config?.tts_enabled ?? false)
  const { play } = r
  const ready = data !== undefined && !noConfig

  useEffect(() => {
    if (ready && autoplay) void play(0, false)
  }, [ready, autoplay, play])

  const leave = () => { r.halt(); void go('/hop-thu') }
  if (isPending || noConfig) return <Blank />
  const q = questions[r.index]
  if (!q)
    return (
      <Shell theme="day" back={leave}>
        <section className="screen">
          <Heading title={loadError ? 'Chưa mở được câu hỏi' : 'Chưa có câu hỏi nào để nghe'}>{loadError?.message}</Heading>
          <Art kind="goat" />
          <Panel>{loadError ? <button type="button" className="btn" onClick={() => refetch()}>Thử lại</button> : <button type="button" className="btn" onClick={leave}>Về hộp thư</button>}</Panel>
        </section>
      </Shell>
    )

  const { status } = r
  const words = q.body.split(/\s+/)
  const n = q.body.length
  const size = n > 140 ? 'text-[21px] min-[700px]:text-[34px]' : n > 70 ? 'text-[26px] min-[700px]:text-[46px]' : 'text-[33px] min-[700px]:text-[46px]'
  const last = r.index >= questions.length - 1
  const done = status === 'done'
  const busy = status === 'playing' || status === 'loading'
  const state = { error: 'Chưa tạo được giọng đọc', loading: 'Đang chuẩn bị giọng đọc', playing: 'Đang đọc', done: `Đã đọc hết ${questions.length} câu hỏi`, idle: r.word < 0 ? 'Sẵn sàng đọc' : 'Đang tạm dừng' }[status]
  const label = { error: 'Thử lại', loading: 'Tạm dừng', playing: 'Tạm dừng', done: 'Nghe lại từ đầu', idle: 'Đọc tiếp' }[status]
  const openReply = () => { r.halt(); void go(`/hop-thu?tab=q&tin=${q.id}`) }

  return (
    <Shell theme="day" level={2} back={leave} progress={{ at: r.index + 1, of: questions.length, unit: 'Câu' }}>
      <section className="screen">
        <div key={q.id} className="flex flex-col gap-3.5" style={{ animation: 'ask .5s cubic-bezier(.22,.61,.36,1)' }}>
          <strong style={{ fontSize: 'var(--body)', color: 'var(--acc)' }}>{q.anonymous ? 'Có người hỏi' : `${q.sender_name} hỏi`}</strong>
          <p className={`leading-[1.24] font-extrabold tracking-[-.015em] wrap-anywhere ${size}`}>
            {words.map((w, i) => (
              <span
                key={i}
                style={{
                  color: !done && r.word >= 0 && Math.abs(i - r.word) < 2 ? 'var(--acc)' : 'var(--ink)',
                  opacity: done || i <= r.word ? 1 : r.word >= 0 && i === r.word + 1 ? 0.8 : 0.5,
                  transition: 'opacity .5s, color .5s',
                }}
              >{w} </span>
            ))}
          </p>
        </div>
        <Art kind="goat" nodding={status === 'playing'} />
        <Panel gap={12}>
          <span role="status" className="text-center text-[15px] font-bold">{state}</span>
          {r.device && status !== 'error' && <span className="-mt-1.5 text-center text-sm">Đang dùng giọng có sẵn của máy</span>}
          {status === 'error' ? (
            <p role="alert" className="text-center text-[15px] leading-[1.45]">{r.error}</p>
          ) : (
            <div aria-hidden="true" className="flex h-[52px] items-center justify-center gap-[5px]">
              {Array.from({ length: 27 }, (_, i) => (
                <span
                  key={i}
                  ref={(el) => { r.bars.current[i] = el }}
                  className="w-[5px] rounded-full"
                  style={{
                    height: Math.round(20 + 32 * Math.sin((Math.PI * (i + 1)) / 28)),
                    background: 'var(--acc)',
                    transform: 'scaleY(.18)',
                    animation: r.device && status === 'playing' ? `wave ${(0.38 + ((i * 7) % 5) * 0.07).toFixed(2)}s ease-in-out -${(((i * 13) % 10) / 10).toFixed(1)}s infinite alternate` : 'none',
                  }}
                />
              ))}
            </div>
          )}
          <div className="flex items-center justify-center gap-[22px]">
            <button type="button" aria-label="Câu trước" disabled={r.index === 0} onClick={() => r.play(r.index - 1, r.device)} className="surface flex size-14 items-center justify-center rounded-full border disabled:opacity-40" style={{ borderColor: 'var(--line)' }}><Prev size={24} /></button>
            <button
              type="button"
              aria-label={label}
              onClick={() => { if (busy) r.pause(); else { unlockAudio(); r.resume() } }}
              className="flex size-[76px] items-center justify-center rounded-full"
              style={{ background: 'var(--pri)', color: 'var(--pri-ink)', boxShadow: '0 10px 24px rgba(50,8,10,.22)' }}
            >
              {status === 'loading' ? <Spinner /> : status === 'playing' ? <Pause /> : status === 'error' ? <Retry size={30} /> : <Play size={32} />}
            </button>
            <button type="button" aria-label="Câu sau" disabled={last} onClick={() => r.play(r.index + 1, r.device)} className="surface flex size-14 items-center justify-center rounded-full border disabled:opacity-40" style={{ borderColor: 'var(--line)' }}><Next size={24} /></button>
          </div>
          {status === 'error' && !r.mute ? (
            <button type="button" className="btn-text" onClick={() => { unlockAudio(); void r.play(r.index, true) }}>Dùng giọng có sẵn của máy</button>
          ) : (
            <button type="button" className="btn-text" onClick={openReply}>{q.answer ? 'Xem câu trả lời' : 'Trả lời câu này'}</button>
          )}
          {loadError && <Alert>{loadError.message}</Alert>}
        </Panel>
      </section>
    </Shell>
  )
}
