import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { api, ApiError, googleUrl, leave } from '../api/client'
import { useCache } from '../api/hooks'
import type { Me, ProfileUpdate } from '../api/types'
import { AvatarEditor } from '../components/AvatarEditor'
import { CopyLink } from '../components/CopyLink'
import { Shell } from '../components/Shell'
import { Alert, Field, GoogleButton, Heading, Panel, Sheet, SwitchRow } from '../components/ui'
import { GOOGLE_ERRORS, passwordOk, showUrl } from '../lib/util'

const say = (e: unknown) => (e instanceof ApiError ? (Object.values(e.fields)[0] ?? e.message) : 'Có lỗi xảy ra. Bạn thử lại nhé.')

function DeleteAccount({ me, confirmed, failure, onClose }: { me: Me; confirmed: boolean; failure: string; onClose: () => void }) {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(failure)
  const google = me.login === 'google'
  const remove = async () => {
    setBusy(true)
    setError('')
    try {
      await api.deleteMe(google ? {} : { password })
      location.replace(import.meta.env.BASE_URL)
    } catch (e) {
      setError(say(e))
      setBusy(false)
    }
  }
  return (
    <Sheet title="Xóa tài khoản?" onClose={onClose}>
      <p className="text-[15px] leading-normal">Hộp thư, link, mọi lời chúc, câu hỏi và câu trả lời sẽ bị xóa hẳn. Không lấy lại được.</p>
      <Alert>{error}</Alert>
      {google && !confirmed ? (
        <>
          <p className="text-[15px] leading-normal">Bạn xác nhận lại bằng Google trước khi xóa nhé.</p>
          <GoogleButton onClick={() => location.assign(googleUrl('delete'))}>Xác nhận bằng Google</GoogleButton>
        </>
      ) : (
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (google || password) void remove() }}>
          {!google && <Field id="del-pw" label="Nhập mật khẩu để xác nhận" type="password" autoComplete="current-password" maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} />}
          <button type="submit" className="btn" disabled={busy || (!google && !password)}>Xóa vĩnh viễn</button>
        </form>
      )}
      <button type="button" className="min-h-12 text-base font-bold" onClick={onClose}>Giữ lại tài khoản</button>
    </Sheet>
  )
}

function ChangePassword({ username, onClose }: { username: string; onClose: () => void }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')
  const change = async () => {
    setBusy(true)
    setError('')
    try {
      await api.changePassword({ current_password: current, new_password: next })
      setDone(true)
    } catch (e) {
      setError(say(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet title={done ? 'Đã đổi mật khẩu' : 'Đổi mật khẩu'} onClose={onClose}>
      {done ? (
        <>
          <p role="status" className="text-[15px] leading-normal">Các máy khác đang đăng nhập đã bị thoát ra. Lần sau bạn dùng mật khẩu mới nhé.</p>
          <button type="button" className="btn" onClick={onClose}>Xong</button>
        </>
      ) : (
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (current && passwordOk(next) && !busy) void change() }}>
          <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />
          <Field id="old-pw" label="Mật khẩu hiện tại" type="password" autoComplete="current-password" maxLength={128} value={current} onChange={(e) => setCurrent(e.target.value)} />
          <Field id="new-pw" label="Mật khẩu mới" type="password" autoComplete="new-password" maxLength={128} value={next} onChange={(e) => setNext(e.target.value)} />
          {next !== '' && !passwordOk(next) && <Alert>Mật khẩu cần ít nhất 8 ký tự.</Alert>}
          <Alert>{error}</Alert>
          <button type="submit" className="btn" disabled={busy || !current || !passwordOk(next)}>Đổi mật khẩu</button>
          <button type="button" className="min-h-12 text-base font-bold" onClick={onClose}>Hủy</button>
        </form>
      )}
    </Sheet>
  )
}

export default function Settings({ me }: { me: Me }) {
  const go = useNavigate()
  const cache = useCache()
  const [params, setParams] = useSearchParams()
  const { profile } = me
  const [name, setName] = useState(profile.display_name)
  const [greeting, setGreeting] = useState(profile.greeting)
  const [color, setColor] = useState(profile.avatar_color)
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const confirmed = params.get('google') === 'da-xac-nhan'
  const failure = GOOGLE_ERRORS[params.get('loi') ?? ''] ?? ''
  const [deleting, setDeleting] = useState(confirmed || failure !== '')
  const [changing, setChanging] = useState(false)
  const changed = name.trim() !== profile.display_name || greeting.trim() !== profile.greeting || color !== profile.avatar_color

  const update = async (body: ProfileUpdate) => {
    setBusy(true)
    setError('')
    setSaved(false)
    try {
      cache.setProfile(await api.updateProfile(body))
      return true
    } catch (e) {
      setError(say(e))
      return false
    } finally {
      setBusy(false)
    }
  }
  const logout = async () => {
    try {
      await leave()
    } catch (e) {
      setError(say(e))
    }
  }
  return (
    <Shell theme="day" level={2} back={() => go('/hop-thu')}>
      <section className="screen justify-start!">
        <Heading title="Cài đặt" />
        <Alert>{error}</Alert>
        <Panel onSubmit={async () => { if (name.trim() && changed && !busy) setSaved(await update({ display_name: name.trim(), greeting: greeting.trim(), avatar_color: color })) }}>
          <AvatarEditor profile={profile} name={name} color={color} onColor={(c) => { setSaved(false); setColor(c) }} />
          <Field id="set-name" label="Tên hiển thị" autoComplete="name" maxLength={24} value={name} onChange={(e) => { setSaved(false); setName(e.target.value) }} />
          <label htmlFor="set-greet" className="label">Giới thiệu</label>
          <textarea id="set-greet" maxLength={90} value={greeting} onChange={(e) => { setSaved(false); setGreeting(e.target.value) }} className="field h-[114px]!" />
          <button type="submit" className="btn" disabled={busy || !changed || !name.trim()}>{saved && !changed ? 'Đã lưu' : 'Lưu thay đổi'}</button>
        </Panel>
        <Panel>
          <SwitchRow title="Công khai lời chúc" note="Ai có link cũng xem được" on={profile.wishes_public} disabled={busy} onToggle={() => update({ wishes_public: !profile.wishes_public })} />
          <SwitchRow title="Công khai câu hỏi" note="Hiện kèm câu trả lời của bạn" on={profile.questions_public} disabled={busy} onToggle={() => update({ questions_public: !profile.questions_public })} />
          <p className="text-sm leading-[1.45]">Chỉ những tin bạn cho hiện mới lên trang công khai. Tin mới luôn là riêng tư.</p>
        </Panel>
        <Panel>
          <span className="label">Link của bạn</span>
          <span className="surface rounded-[18px] px-4 py-3.5 text-[15px] font-bold wrap-anywhere">{showUrl(profile.url)}</span>
          <CopyLink profile={profile} />
        </Panel>
        <Panel gap={6}>
          <p className="pb-2 text-[15px]">{me.login === 'google' ? 'Bạn đăng nhập bằng Google.' : <>Bạn đăng nhập bằng username <strong className="wrap-anywhere">{me.username}</strong>.</>}</p>
          <button type="button" className="btn btn-surface" onClick={logout}>Đăng xuất</button>
          {me.login === 'username' && <button type="button" className="btn-text" onClick={() => setChanging(true)}>Đổi mật khẩu</button>}
          <button type="button" className="btn-text" onClick={() => go('/rieng-tu')}>Quyền riêng tư</button>
          <button type="button" className="btn-text" onClick={() => setDeleting(true)}>Xóa tài khoản</button>
        </Panel>
      </section>
      {changing && <ChangePassword username={me.username ?? ''} onClose={() => setChanging(false)} />}
      {deleting && <DeleteAccount me={me} confirmed={confirmed} failure={failure} onClose={() => { setDeleting(false); setParams({}, { replace: true }) }} />}
    </Shell>
  )
}
