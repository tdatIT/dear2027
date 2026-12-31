import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { api, ApiError } from '../api/client'
import { Art } from '../components/Art'
import { Arrow } from '../components/icons'
import { Shell } from '../components/Shell'
import { Alert, Field, Heading, Panel } from '../components/ui'
import { passwordOk } from '../lib/util'

/** Opened from the email. The token is behind the #, so it never reaches a server log. */
export default function ResetPassword() {
  const go = useNavigate()
  const token = useLocation().hash.slice(1)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [dead, setDead] = useState(false)

  const save = async () => {
    setBusy(true)
    setError('')
    try {
      await api.resetPassword({ token, new_password: password })
      // A full page load, because this browser may still show the account that was just signed out.
      location.replace(`${import.meta.env.BASE_URL}dang-nhap?mat-khau-moi`)
    } catch (e) {
      if (e instanceof ApiError && e.code === 'reset_link_invalid') setDead(true)
      setError(e instanceof ApiError ? (Object.values(e.fields)[0] ?? e.message) : 'Có lỗi xảy ra. Bạn thử lại nhé.')
      setBusy(false)
    }
  }
  const ready = passwordOk(password) && !busy
  return (
    <Shell theme="night" level={1} back={() => go('/dang-nhap')}>
      <section className="screen">
        {dead || !token ? (
          <>
            <Heading title="Link không dùng được">Mỗi link chỉ dùng được một lần, trong 30 phút.</Heading>
            <Art kind="horse" />
            <Panel gap={14}>
              <Alert>{error || 'Link này bị thiếu một phần. Bạn mở lại từ email, hoặc xin link mới nhé.'}</Alert>
              <button type="button" className="btn" onClick={() => go('/quen-mat-khau', { replace: true })}>Xin link mới<Arrow /></button>
            </Panel>
          </>
        ) : (
          <>
            <Heading title="Đặt mật khẩu mới">Đặt xong, mọi máy đang đăng nhập tài khoản này sẽ bị thoát ra.</Heading>
            <Art kind="horse" />
            <Panel gap={14} onSubmit={() => ready && save()}>
              <Field id="rp-new" label="Mật khẩu mới" type="password" autoComplete="new-password" maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} />
              {password !== '' && !passwordOk(password) && <Alert>Mật khẩu cần ít nhất 8 ký tự.</Alert>}
              <Alert>{error}</Alert>
              <button type="submit" className="btn" disabled={!ready}>Lưu mật khẩu mới<Arrow /></button>
            </Panel>
          </>
        )}
      </section>
    </Shell>
  )
}
