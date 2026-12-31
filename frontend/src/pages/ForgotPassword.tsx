import { useState } from 'react'
import { useNavigate } from 'react-router'
import { api, ApiError } from '../api/client'
import { useConfig } from '../api/hooks'
import { Art } from '../components/Art'
import { useCaptcha } from '../components/Captcha'
import { Arrow } from '../components/icons'
import { Shell } from '../components/Shell'
import { Alert, Field, Heading, Notice, Panel, UsernameField } from '../components/ui'
import { emailOk, usernameOk } from '../lib/util'

export default function ForgotPassword() {
  const go = useNavigate()
  const { data: config } = useConfig()
  const captcha = useCaptcha()
  const [typedName, setUsername] = useState('')
  const [typedEmail, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  const username = typedName.trim()
  const email = typedEmail.trim()
  const ready = usernameOk(username) && emailOk(email) && captcha.token !== '' && !busy

  const ask = async () => {
    setBusy(true)
    setError('')
    try {
      await api.forgotPassword({ username, email, captcha_token: captcha.token })
      setSent(true)
    } catch (e) {
      setError(e instanceof ApiError ? (Object.values(e.fields)[0] ?? e.message) : 'Có lỗi xảy ra. Bạn thử lại nhé.')
      captcha.reset()
    } finally {
      setBusy(false)
    }
  }
  const login = <button type="button" className="btn-text" onClick={() => go('/dang-nhap')}>Về trang đăng nhập</button>
  return (
    <Shell theme="night" level={1} back={() => go('/dang-nhap')}>
      {sent ? (
        <section className="screen">
          <Heading title="Bạn kiểm tra email nhé">Nếu username và email khớp với một tài khoản, link đặt lại mật khẩu đang được gửi tới <strong className="wrap-anywhere">{email}</strong>.</Heading>
          <Art kind="goat" />
          <Panel gap={14}>
            <p role="status" className="text-[15px] leading-normal">Link dùng được một lần, trong 30 phút. Chưa thấy mail thì bạn xem thử mục Spam.</p>
            <button type="button" className="btn btn-surface" onClick={() => setSent(false)}>Nhập lại thông tin</button>
            {login}
          </Panel>
        </section>
      ) : (
        <section className="screen">
          <Heading title="Quên mật khẩu?">Nhập username và email lúc đăng ký để nhận link đặt lại mật khẩu.</Heading>
          <Art kind="horse" />
          <Panel gap={14} onSubmit={() => ready && ask()}>
            {config?.password_reset_enabled === false ? (
              <Notice>Đặt lại mật khẩu qua email đang tạm tắt. Bạn quay lại sau nhé.</Notice>
            ) : (
              <>
                <UsernameField id="fp-name" value={typedName} onText={setUsername} />
                <Field id="fp-email" label="Email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={254} value={typedEmail} onChange={(e) => setEmail(e.target.value)} />
                <p className="text-sm leading-[1.45]">Tài khoản Google không có mật khẩu ở đây, bạn đăng nhập bằng nút Google nhé.</p>
                {captcha.element}
                <Alert>{error}</Alert>
                <button type="submit" className="btn" disabled={!ready}>Gửi link cho tôi<Arrow /></button>
              </>
            )}
            {login}
          </Panel>
        </section>
      )}
    </Shell>
  )
}
