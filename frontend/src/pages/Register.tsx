import { useState } from 'react'
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router'
import { api, ApiError, googleUrl, leave } from '../api/client'
import { useCache, useConfig, useMe, useUsernameCheck } from '../api/hooks'
import type { AvatarColor } from '../api/types'
import { Art } from '../components/Art'
import { useCaptcha } from '../components/Captcha'
import { AvatarEditor } from '../components/AvatarEditor'
import { CopyLink } from '../components/CopyLink'
import { Arrow } from '../components/icons'
import { Blank, Shell } from '../components/Shell'
import { Alert, Avatar, Divider, Field, GoogleButton, Heading, Notice, Panel, SwitchRow, UsernameField } from '../components/ui'
import { emailOk, IN_APP_NOTE, inAppBrowser, passwordOk, showUrl, usernameOk } from '../lib/util'

type Step = 'username' | 'name' | 'password' | 'greeting' | 'public' | 'share'
// The separate name step is only for accounts that exist but have not finished the wizard, so it takes the place of the password step.
const AT: Record<Step, number> = { username: 1, name: 2, password: 2, greeting: 3, public: 4, share: 0 }
const GREETING = 'Kể mình nghe một điều bạn mong mình làm được trong năm 2027 nhé!'

function PasswordStep({ onSubmit, busy, error }: { onSubmit: (email: string, password: string, token: string) => Promise<boolean>; busy: boolean; error: string }) {
  const [typedEmail, setEmail] = useState('')
  const [left, setLeft] = useState(false)
  const email = typedEmail.trim()
  const [pw, setPw] = useState('')
  const [show, setShow] = useState(false)
  const captcha = useCaptcha()
  const ok = emailOk(email) && passwordOk(pw) && captcha.token !== '' && !busy
  return (
    <Panel onSubmit={async () => { if (ok && !(await onSubmit(email, pw, captcha.token))) captcha.reset() }}>
      <Field id="email" label="Email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={254} value={typedEmail} onChange={(e) => setEmail(e.target.value)} onBlur={() => setLeft(true)} />
      {left && email !== '' && !emailOk(email)
        ? <Alert>Bạn kiểm tra lại email nhé, ví dụ ten@example.com.</Alert>
        : <p className="text-sm leading-[1.45]">Dùng để lấy lại mật khẩu sau này. Người khác không thấy email của bạn.</p>}
      <label htmlFor="pw" className="label">Mật khẩu</label>
      <div className="relative">
        <input id="pw" type={show ? 'text' : 'password'} autoComplete="new-password" maxLength={128} value={pw} onChange={(e) => setPw(e.target.value)} className="field pr-[76px]!" />
        <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'} className="absolute top-1.5 right-1.5 h-11 px-3.5 text-[15px] font-extrabold" style={{ color: 'var(--acc)' }}>{show ? 'Ẩn' : 'Hiện'}</button>
      </div>
      {pw !== '' && !passwordOk(pw) && <Alert>Mật khẩu cần ít nhất 8 ký tự.</Alert>}
      {captcha.element}
      <Alert>{error}</Alert>
      <button type="submit" className="btn" disabled={!ok}>Tạo tài khoản<Arrow /></button>
    </Panel>
  )
}

export default function Register() {
  const go = useNavigate()
  const cache = useCache()
  const [params] = useSearchParams()
  const from = (useLocation().state as { from?: string } | null)?.from
  const { data: config } = useConfig()
  const { data: me, isPending } = useMe()
  // An account that exists but has not finished the wizard (Google, or a reload half-way) carries on instead of registering again.
  const [resumed, setResumed] = useState(params.has('google'))
  const [step, setStep] = useState<Step>('username')
  const [username, setUsername] = useState('')
  const [typedName, setName] = useState<string | null>(null)
  const [typedGreeting, setGreeting] = useState<string | null>(null)
  const [pickedColor, setColor] = useState<AvatarColor | null>(null)
  const [wishes, setWishes] = useState(true)
  const [questions, setQuestions] = useState(false)
  const [taken, setTaken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const check = useUsernameCheck(username, step === 'username' && usernameOk(username))

  const profile = me?.profile
  const name = typedName ?? (resumed ? (profile?.display_name ?? '') : '')
  const greeting = typedGreeting ?? (profile?.greeting || GREETING)
  const color = pickedColor ?? profile?.avatar_color ?? 'gold'

  if (isPending) return <Blank theme="night" />
  // A Google account without a username picks one in the first step, even when the wizard was finished before.
  const choosing = !!me && !me.username
  if (step === 'username' && me) {
    if (!choosing && me.profile.onboarded) return <Navigate to="/hop-thu" replace />
    if (!resumed) setResumed(true)
    if (!choosing) setStep('name')
  }
  if (resumed && !me) return <Navigate to="/dang-nhap" replace />
  if (resumed && step === 'name' && me?.profile.onboarded) return <Navigate to="/hop-thu" replace />

  const attempt = async (work: () => Promise<void>): Promise<boolean> => {
    setBusy(true)
    setError('')
    try {
      await work()
      return true
    } catch (e) {
      setError(e instanceof ApiError ? (Object.values(e.fields)[0] ?? e.message) : 'Có lỗi xảy ra. Bạn thử lại nhé.')
      return false
    } finally {
      setBusy(false)
    }
  }
  const to = (s: Step) => { setError(''); setStep(s) }

  const checkUsername = () => attempt(async () => {
    if ((await check.ask()).available) to('password')
  })
  const saveName = () => attempt(async () => {
    cache.setProfile(await api.updateProfile({ display_name: name.trim() }))
    to('greeting')
  })
  const orTaken = (e: unknown) => {
    if (!(e instanceof ApiError && e.code === 'username_taken')) throw e
    check.forget()
    setTaken(username)
    to('username')
  }
  const chooseUsername = () => attempt(async () => {
    const chosen = await api.chooseUsername(username).catch(orTaken)
    if (!chosen) return
    try {
      chosen.profile = await api.updateProfile({ display_name: name.trim() })
      if (!chosen.profile.onboarded) to('greeting')
    } finally {
      await cache.signIn(chosen) // the username is saved, so if renaming fails only the name is asked again
    }
  })
  const register = (email: string, password: string, captcha_token: string) => attempt(async () => {
    const r = await api.register({ username, email, password, display_name: name.trim(), captcha_token }).catch(orTaken)
    if (!r) return
    await cache.signIn(r.me)
    to('greeting')
  })
  const saveGreeting = () => attempt(async () => {
    cache.setProfile(await api.updateProfile({ greeting: greeting.trim(), avatar_color: color }))
    to('public')
  })
  const finish = () => attempt(async () => {
    cache.setProfile(await api.updateProfile({ wishes_public: wishes, questions_public: questions, onboarded: true }))
    to('share')
  })

  const at = choosing && step === 'username' ? 2 : AT[step]
  const afterAccount = at >= 3 || step === 'share'
  const back = {
    username: choosing ? undefined : () => go(from ?? '/'),
    name: undefined,
    password: () => to('username'),
    greeting: resumed ? () => to('name') : undefined, // right after creating the account there is no way back to the password step
    public: () => to('greeting'),
    share: undefined,
  }[step]
  const isTaken = username !== '' && (taken === username || check.result?.available === false)
  const ready = usernameOk(username) && !isTaken && name.trim() !== '' && !busy
  const suggestion = check.result?.suggestion
  const canGoogle = config?.google_enabled ?? false
  // Someone who picked the wrong Google account is otherwise stuck here: every other page leads back to this one.
  const switchAccount = resumed && me && (
    <button type="button" className="btn-text" disabled={busy} onClick={() => attempt(() => leave('dang-nhap'))}>Đổi tài khoản</button>
  )
  const nameField = (
    <>
      <Field id="name" label="Tên hiển thị" autoComplete="name" maxLength={24} value={name} onChange={(e) => setName(e.target.value)} />
      {typedName !== null && !name.trim() && <Alert>Bạn nhập tên để tiếp tục nhé.</Alert>}
    </>
  )

  return (
    <Shell theme={afterAccount ? 'day' : 'night'} level={step === 'username' ? 1 : 2} back={back} progress={step === 'share' || (choosing && profile?.onboarded) ? undefined : { at, of: 4 }}>
      {step === 'username' && (
        <section className="screen">
          <Heading title="Chọn username và tên">
            {!choosing ? 'Username để đăng nhập và làm link của bạn. Tên hiện trên trang nhận lời chúc.'
              : profile?.onboarded ? 'Link của bạn sẽ dùng username này. Link cũ bạn đã gửi vẫn mở được.'
                : 'Link của bạn dùng username này. Tên hiện trên trang nhận lời chúc.'}
          </Heading>
          <Art kind="horse" />
          <Panel gap={14} onSubmit={() => ready && (choosing ? chooseUsername() : checkUsername())}>
            {canGoogle && !choosing && (inAppBrowser() ? <Notice>{IN_APP_NOTE}</Notice> : <GoogleButton onClick={() => location.assign(googleUrl())} />)}
            {canGoogle && !choosing && <Divider />}
            <UsernameField id="user" value={username} onText={setUsername} />
            {username !== '' && !usernameOk(username) && <Alert>Username dài 3 đến 49 ký tự, chỉ gồm chữ không dấu, số, dấu chấm và gạch dưới, không bắt đầu hay kết thúc bằng dấu chấm.</Alert>}
            {check.checking && !isTaken && <p role="status" className="text-[15px]">Đang kiểm tra...</p>}
            {check.result?.available && !isTaken && <p role="status" className="text-[15px] wrap-anywhere">Username này dùng được. Link của bạn: <strong>{location.host}{import.meta.env.BASE_URL}u/{username}</strong></p>}
            {isTaken && (
              <Alert>
                Username này đã có người dùng.{' '}
                {suggestion && <>Bạn thử <button type="button" className="font-extrabold underline underline-offset-3" onClick={() => setUsername(suggestion)}>{suggestion}</button> nhé.</>}
              </Alert>
            )}
            {nameField}
            <Alert>{error}</Alert>
            <button type="submit" className="btn" disabled={!ready}>Tiếp tục<Arrow /></button>
            {switchAccount}
          </Panel>
        </section>
      )}
      {step === 'name' && (
        <section className="screen">
          <Heading title="Mọi người gọi bạn là gì?">Tên này hiện trên trang nhận lời chúc của bạn.</Heading>
          <Art kind="horse" />
          <Panel onSubmit={() => name.trim() && !busy && saveName()}>
            {nameField}
            <Alert>{error}</Alert>
            <button type="submit" className="btn" disabled={!name.trim() || busy}>Tiếp tục<Arrow /></button>
            {switchAccount}
          </Panel>
        </section>
      )}
      {step === 'password' && (
        <section className="screen">
          <Heading title="Thêm email và mật khẩu">Bước cuối để tạo tài khoản.</Heading>
          <Art kind="horse" />
          <PasswordStep onSubmit={register} busy={busy} error={error} />
        </section>
      )}
      {step === 'greeting' && (
        <section className="screen">
          <Heading title={<>Chào 2027, {name.trim()}!</>}>Viết vài dòng giới thiệu để bạn bè biết nên gửi gì.</Heading>
          <Art kind="goat" />
          <Panel onSubmit={() => !busy && saveGreeting()}>
            {profile && <AvatarEditor profile={profile} name={name} color={color} onColor={setColor} />}
            <label htmlFor="greet" className="label">Giới thiệu</label>
            <textarea id="greet" maxLength={90} value={greeting} onChange={(e) => setGreeting(e.target.value)} className="field h-[114px]!" />
            <Alert>{error}</Alert>
            <button type="submit" className="btn" disabled={busy}>Tiếp tục<Arrow /></button>
          </Panel>
        </section>
      )}
      {step === 'public' && (
        <section className="screen">
          <Heading title="Ai được xem những gì bạn nhận?">Tắt thì chỉ mình bạn đọc được. Bạn đổi lại lúc nào cũng được.</Heading>
          <Art kind="goat" />
          <Panel>
            <SwitchRow title="Công khai lời chúc" note="Ai có link cũng xem được" on={wishes} onToggle={() => setWishes(!wishes)} />
            <SwitchRow title="Công khai câu hỏi" note="Hiện kèm câu trả lời của bạn" on={questions} onToggle={() => setQuestions(!questions)} />
            <Alert>{error}</Alert>
            <button type="button" className="btn" disabled={busy} onClick={finish}>Tạo link của tôi<Arrow /></button>
          </Panel>
        </section>
      )}
      {step === 'share' && profile && (
        <section className="screen">
          <Heading title="Link của bạn đã sẵn sàng">Gửi cho bạn bè, dán lên bio hoặc story.</Heading>
          <Art kind="goat" />
          <Panel>
            <div className="surface flex flex-col gap-3.5 rounded-3xl p-[18px]">
              <div className="flex items-center gap-4">
                <Avatar name={profile.display_name} color={profile.avatar_color} src={profile.avatar_url} />
                <strong className="text-[19px] wrap-anywhere">{profile.display_name}</strong>
              </div>
              <span className="text-[15px] font-bold wrap-anywhere" style={{ color: 'var(--acc)' }}>{showUrl(profile.url)}</span>
            </div>
            <CopyLink profile={profile} />
            <button type="button" className="btn-text" onClick={() => go('/hop-thu', { replace: true })}>Mở hộp thư</button>
          </Panel>
        </section>
      )}
    </Shell>
  )
}
