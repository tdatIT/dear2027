import { useState } from 'react'
import { useNavigate } from 'react-router'
import { api, ApiError } from '../api/client'
import { useCache } from '../api/hooks'
import { useCaptcha } from '../components/Captcha'
import { Arrow } from '../components/icons'
import { Recovery } from '../components/Recovery'
import { Shell } from '../components/Shell'
import { Alert, Field, Heading, Panel, UsernameField } from '../components/ui'
import { codeOk, passwordOk, usernameOk } from '../lib/util'

export default function Reset() {
  const go = useNavigate()
  const cache = useCache()
  const captcha = useCaptcha()
  const [username, setUsername] = useState('')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [newCode, setNewCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const ready = usernameOk(username) && codeOk(code) && passwordOk(password) && captcha.token !== '' && !busy

  const reset = async () => {
    setBusy(true)
    setError('')
    try {
      const r = await api.reset({ username, recovery_code: code, new_password: password, captcha_token: captcha.token })
      cache.signIn(r.me)
      setNewCode(r.recovery_code)
    } catch (e) {
      setError(e instanceof ApiError ? (Object.values(e.fields)[0] ?? e.message) : 'Có lỗi xảy ra. Bạn thử lại nhé.')
      captcha.reset()
    }
    setBusy(false)
  }
  // Mã cũ đã bị thay, nên phải hiện mã mới trước khi vào hộp thư.
  if (newCode) return <Recovery code={newCode} onDone={() => go('/hop-thu', { replace: true })} />
  return (
    <Shell theme="night" level={1} back={() => go('/dang-nhap')}>
      <section className="screen">
        <Heading title="Đặt lại mật khẩu">Nhập mã khôi phục bạn đã lưu lúc tạo tài khoản.</Heading>
        <Panel gap={14} onSubmit={() => ready && reset()}>
          <UsernameField id="fu" value={username} onText={setUsername} />
          <Field id="fc" label="Mã khôi phục" autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="XXXX-XXXX-XXXX" maxLength={32} value={code} onChange={(e) => setCode(e.target.value)} />
          <Field id="fp" label="Mật khẩu mới" type="password" autoComplete="new-password" maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} />
          {password !== '' && !passwordOk(password) && <Alert>Mật khẩu cần ít nhất 8 ký tự.</Alert>}
          {captcha.element}
          <Alert>{error}</Alert>
          <button type="submit" className="btn" disabled={!ready}>Đổi mật khẩu<Arrow /></button>
        </Panel>
      </section>
    </Shell>
  )
}
