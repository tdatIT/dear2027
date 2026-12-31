import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { api, ApiError } from '../api/client'
import type { Me, OpenReport } from '../api/types'
import { Shell } from '../components/Shell'
import { Alert, Heading, Panel, Sheet } from '../components/ui'
import { REASONS } from '../lib/util'

const say = (e: unknown) => (e instanceof ApiError ? e.message : 'Có lỗi xảy ra. Bạn thử lại nhé.')
const count = (n: number) => n.toLocaleString('vi-VN')
const when = (iso: string) => new Date(iso).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })

function Report({ r, onDone }: { r: OpenReport; onDone: () => Promise<unknown> }) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const settle = async (work: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (e) {
      // Already dealt with elsewhere: reloading the list is enough.
      if (!(e instanceof ApiError && e.code === 'not_found')) {
        setError(say(e))
        setBusy(false)
        return
      }
    }
    setAsking(false)
    await onDone()
    setBusy(false)
  }
  return (
    <article className="msg">
      <span className="text-sm font-bold" style={{ color: 'var(--mute)' }}>{r.kind === 'wish' ? 'Lời chúc' : 'Câu hỏi'} · {when(r.reported_at)}</span>
      <p className="text-[17px] leading-normal whitespace-pre-line wrap-anywhere">{r.body}</p>
      <p className="rounded-2xl px-3.5 py-3 text-[15px] leading-normal whitespace-pre-line wrap-anywhere" style={{ background: 'var(--ans)' }}>
        <strong>{REASONS[r.reason]}</strong>{r.note && <><br />{r.note}</>}
      </p>
      {!asking && <Alert>{error}</Alert>}
      <div className="flex gap-2">
        <button type="button" className="btn-outline flex-1" disabled={busy} onClick={() => settle(() => api.dismissReport(r.id))}>Bỏ qua</button>
        <button type="button" className="btn-outline flex-1" disabled={busy} onClick={() => { setError(''); setAsking(true) }}>Xóa tin</button>
      </div>
      {asking && (
        <Sheet title="Xóa tin này?" onClose={() => setAsking(false)}>
          <p className="text-[15px] leading-normal">Tin sẽ mất hẳn khỏi hộp thư của người nhận, không lấy lại được.</p>
          <Alert>{error}</Alert>
          <button type="button" className="btn" disabled={busy} onClick={() => settle(() => api.removeReported(r.id))}>Xóa tin</button>
          <button type="button" className="min-h-12 text-base font-bold" onClick={() => setAsking(false)}>Giữ lại</button>
        </Sheet>
      )}
    </article>
  )
}

/** Signed in with an ordinary account. The backend does the refusing; this screen only helps to switch accounts. */
function SwitchAccount({ me }: { me: Me }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const change = async () => {
    setBusy(true)
    setError('')
    try {
      await api.logout()
      location.replace(`${import.meta.env.BASE_URL}dang-nhap`)
    } catch (e) {
      setError(say(e))
      setBusy(false)
    }
  }
  return (
    <Shell theme="day" level={2}>
      <section className="screen">
        <Heading title="Trang này cần tài khoản admin">Bạn đang đăng nhập bằng tài khoản {me.username ?? me.profile.display_name}.</Heading>
        <Panel>
          <Alert>{error}</Alert>
          <button type="button" className="btn" disabled={busy} onClick={change}>Đổi tài khoản</button>
        </Panel>
      </section>
    </Shell>
  )
}

export default function Admin({ me }: { me: Me }) {
  return me.is_admin ? <Dashboard /> : <SwitchAccount me={me} />
}

function Dashboard() {
  const { data, error, isFetching, refetch } = useQuery({ queryKey: ['admin'], queryFn: api.adminOverview, refetchOnWindowFocus: true })
  const [failure, setFailure] = useState('')
  const logout = async () => {
    try {
      await api.logout()
      location.replace(import.meta.env.BASE_URL)
    } catch (e) {
      setFailure(say(e))
    }
  }
  const totals: [string, number][] = data ? [['Tài khoản', data.users], ['Tin nhắn', data.wishes + data.questions]] : []
  return (
    <Shell theme="day" level={2}>
      <section className="screen screen-list">
        <Heading title="Quản trị" />
        {error && <div className="msg"><Alert>{error.message}</Alert></div>}
        {data && (
          <>
            <dl className="grid grid-cols-2 gap-3.5">
              {totals.map(([label, n]) => (
                <div key={label} className="msg gap-1!">
                  <dt className="text-[15px] font-bold" style={{ color: 'var(--mute)' }}>{label}</dt>
                  <dd className="text-[34px] leading-tight font-extrabold tabular-nums">{count(n)}</dd>
                  {label === 'Tin nhắn' && <dd className="text-sm leading-[1.45]">{count(data.wishes)} lời chúc, {count(data.questions)} câu hỏi</dd>}
                </div>
              ))}
            </dl>
            <h2 className="text-xl font-extrabold">Tin bị báo cáo ({count(data.reports.length)})</h2>
            {data.reports.length === 0 && <div className="msg"><p className="text-[15px] leading-normal">Không có tin nào đang chờ xử lý.</p></div>}
            <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3.5 min-[700px]:grid-cols-2">
              {data.reports.map((r) => <Report key={r.id} r={r} onDone={refetch} />)}
            </div>
          </>
        )}
        <Alert>{failure}</Alert>
        <div className="flex gap-2">
          <button type="button" className="btn-outline flex-1" disabled={isFetching} onClick={() => refetch()}>{isFetching ? 'Đang tải' : 'Tải lại'}</button>
          <button type="button" className="btn-outline flex-1" onClick={logout}>Đăng xuất</button>
        </div>
      </section>
    </Shell>
  )
}
