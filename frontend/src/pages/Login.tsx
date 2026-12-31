import { useState } from 'react'
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router'
import { api, ApiError, googleUrl } from '../api/client'
import { useCache, useConfig, useMe } from '../api/hooks'
import { Art } from '../components/Art'
import { Arrow } from '../components/icons'
import { Shell } from '../components/Shell'
import { Alert, Divider, Field, GoogleButton, Heading, Notice, Panel, UsernameField } from '../components/ui'
import { GOOGLE_ERRORS, IN_APP_NOTE, inAppBrowser } from '../lib/util'

export default function Login() {
  const go = useNavigate()
  const cache = useCache()
  const [params] = useSearchParams()
  const { data: config } = useConfig()
  const { data: me } = useMe()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(GOOGLE_ERRORS[params.get('loi') ?? ''] ?? '')
  const from = (useLocation().state as { from?: string } | null)?.from
  if (me) return <Navigate to={from ?? (me.is_admin ? '/quan-tri' : '/hop-thu')} replace />

  const login = async () => {
    setBusy(true)
    setError('')
    try {
      await cache.signIn(await api.login({ username: username.trim(), password }))
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Có lỗi xảy ra. Bạn thử lại nhé.')
      setBusy(false)
    }
  }
  const ready = username.trim() !== '' && password !== '' && !busy
  const canGoogle = config?.google_enabled ?? false
  return (
    <Shell theme="night" level={1} back={() => go('/')}>
      <section className="screen">
        <Heading title="Mừng bạn quay lại">Đăng nhập để đọc những gì mọi người đã gửi.</Heading>
        <Art kind="horse" />
        <Panel gap={14} onSubmit={() => ready && login()}>
          {params.has('mat-khau-moi') && <Notice>Đã đặt mật khẩu mới. Bạn đăng nhập lại nhé.</Notice>}
          {canGoogle && (inAppBrowser() ? <Notice>{IN_APP_NOTE}</Notice> : <GoogleButton onClick={() => location.assign(googleUrl())} />)}
          {canGoogle && <Divider />}
          <UsernameField id="lp" value={username} onText={setUsername} />
          <Field
            id="lw"
            label="Mật khẩu"
            type="password"
            autoComplete="current-password"
            maxLength={128}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <Alert>{error}</Alert>
          <button type="submit" className="btn" disabled={!ready}>Đăng nhập<Arrow /></button>
          {config?.password_reset_enabled && <button type="button" className="btn-text" onClick={() => go('/quen-mat-khau')}>Quên mật khẩu?</button>}
        </Panel>
      </section>
    </Shell>
  )
}
