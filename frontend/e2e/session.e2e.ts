/// <reference lib="dom" />
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'

const ORIGIN = 'http://localhost:8787'
const API = `${ORIGIN}/dear2027/api/v1`
const PASSWORD = 'nammoi2027'
const run = Date.now().toString(36)
let count = 0
const newName = (what: string) => `${what}${run}${count++}`

const headers = { Origin: ORIGIN }

/** Makes an account that has finished the wizard. The context ends up signed in. */
async function account(context: BrowserContext, what: string) {
  const username = newName(what)
  const made = await context.request.post(`${API}/auth/register`, {
    headers, data: { username, email: `${username}@example.com`, password: PASSWORD, display_name: `Ten ${what}`, captcha_token: 'x' },
  })
  expect(made.status()).toBe(201)
  const done = await context.request.patch(`${API}/me/profile`, { headers, data: { onboarded: true } })
  expect(done.status()).toBe(200)
  return username
}

const signIn = (context: BrowserContext, username: string) =>
  context.request.post(`${API}/auth/login`, { headers, data: { username, password: PASSWORD } })
const signOut = (context: BrowserContext) => context.request.post(`${API}/auth/logout`, { headers })
const send = (context: BrowserContext, to: string, body: string) =>
  context.request.post(`${API}/profiles/${to}/messages`, { headers, data: { kind: 'wish', body, anonymous: true, captcha_token: 'x' } })
const displayName = async (context: BrowserContext, username: string) =>
  (await (await context.request.get(`${API}/profiles/${username}`)).json()).display_name
const token = async (context: BrowserContext) => (await context.cookies(`${ORIGIN}/dear2027/`)).find((c) => c.name === 'dear_session')

async function fillLogin(page: Page, username: string, password = PASSWORD) {
  await page.getByLabel('Username', { exact: true }).fill(username)
  await page.getByLabel('Mật khẩu', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
}
const inbox = (page: Page) => page.getByRole('heading', { name: 'Hộp thư' })
const loginScreen = (page: Page) => page.getByRole('heading', { name: 'Mừng bạn quay lại' })
/** What a browser does when the person comes back to a tab. */
const comeBack = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })))

test('register, reload half-way, finish, and keep the session', async ({ page, context }) => {
  const username = newName('dk')
  await page.goto('dang-ky')
  await page.getByLabel('Username', { exact: true }).fill(username)
  await page.getByLabel('Tên hiển thị').fill('Minh Ánh')
  await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click()
  await page.getByLabel('Email').fill(`${username}@example.com`)
  await page.getByLabel('Mật khẩu', { exact: true }).fill(PASSWORD)
  await page.getByRole('checkbox').click()
  await page.getByRole('button', { name: 'Tạo tài khoản' }).click()
  await expect(page.getByRole('heading', { name: 'Chào 2027' })).toBeVisible()

  const cookie = await token(context)
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/dear2027' })
  expect(cookie!.expires).toBeGreaterThan(Date.now() / 1000 + 29 * 86400)

  await page.reload()
  await expect(page.getByLabel('Tên hiển thị')).toHaveValue('Minh Ánh')
  await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Chào 2027' })).toBeVisible()
  await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click()
  await page.getByRole('button', { name: 'Tạo link của tôi' }).click()
  await page.getByRole('button', { name: 'Mở hộp thư' }).click()
  await expect(inbox(page)).toBeVisible()
  for (const path of ['dang-ky', 'dang-nhap']) {
    await page.goto(path)
    await expect(inbox(page)).toBeVisible()
  }
})

test('sign in: wrong password, then right, then back to the page that was asked for', async ({ page, context }) => {
  const username = await account(context, 'dn')
  await signOut(context)
  await page.goto('cai-dat')
  await expect(loginScreen(page)).toBeVisible()
  await fillLogin(page, username, 'sai-mat-khau')
  await expect(page.getByText('Username hoặc mật khẩu chưa đúng.')).toBeVisible()
  await fillLogin(page, username)
  await expect(page.getByRole('heading', { name: 'Cài đặt' })).toBeVisible()
})

test('sign out ends the session on the server and the back button shows nothing', async ({ page, context }) => {
  const username = await account(context, 'dx')
  await send(context, username, 'bi mat cua toi')
  await page.goto('hop-thu')
  await expect(page.getByText('bi mat cua toi')).toBeVisible()
  const old = (await token(context))!
  await page.goto('cai-dat')
  await page.getByRole('button', { name: 'Đăng xuất' }).click()
  await expect(page.getByRole('button', { name: 'Tôi đã có tài khoản' })).toBeVisible()
  expect(await token(context)).toBeUndefined()

  await page.evaluate(() => history.back()) // goBack() waits for a load that a cached page never has
  await page.waitForTimeout(1500)
  await expect(page.getByText('bi mat cua toi')).toHaveCount(0)
  await expect(loginScreen(page)).toBeVisible()

  const replay = await context.request.get(`${API}/me`, { headers: { Cookie: `dear_session=${old.value}` } })
  expect(replay.status()).toBe(401)
})

test('switching accounts in one tab leaves nothing of the first one', async ({ page, context }) => {
  const b = await account(context, 'haib')
  await send(context, b, 'tin cua B')
  const a = await account(context, 'haia')
  await send(context, a, 'tin cua A')
  await page.goto('hop-thu')
  await expect(page.getByText('tin cua A')).toBeVisible()
  await page.goto('cai-dat')
  await page.getByRole('button', { name: 'Đăng xuất' }).click()
  await page.getByRole('button', { name: 'Tôi đã có tài khoản' }).click()
  await fillLogin(page, b)
  await expect(page.getByText('tin cua B')).toBeVisible()
  await expect(page.getByText('tin cua A')).toHaveCount(0)
})

test('signing in again ends the session it replaces', async ({ context }) => {
  const a = await account(context, 'thay')
  const old = (await token(context))!
  expect((await signIn(context, a)).status()).toBe(200)
  const replay = await context.request.get(`${API}/me`, { headers: { Cookie: `dear_session=${old.value}` } })
  expect(replay.status()).toBe(401)
})

test('an old tab cannot write into the account another tab switched to', async ({ page, context }) => {
  const b = await account(context, 'tabb')
  const a = await account(context, 'taba')
  await page.goto('cai-dat')
  await expect(page.getByLabel('Tên hiển thị')).toHaveValue('Ten taba')
  await signIn(context, b) // the same cookies as a second tab, without telling the first one

  await page.getByLabel('Tên hiển thị').fill('Ten moi cua A')
  await page.getByRole('button', { name: 'Lưu thay đổi' }).click()
  await page.waitForTimeout(1500)
  expect(await displayName(context, b)).toBe('Ten tabb')
  expect(await displayName(context, a)).toBe('Ten taba')
  await expect(page.getByLabel('Tên hiển thị')).toHaveValue('Ten tabb')
})

test('an old tab follows when the person comes back to it', async ({ page, context }) => {
  const b = await account(context, 'theob')
  await send(context, b, 'tin cua B')
  const a = await account(context, 'theoa')
  await send(context, a, 'tin cua A')
  await page.goto('hop-thu')
  await expect(page.getByText('tin cua A')).toBeVisible()
  await signIn(context, b)
  await comeBack(page)
  await expect(page.getByText('tin cua B')).toBeVisible()
  await expect(page.getByText('tin cua A')).toHaveCount(0)
  await signOut(context)
  await comeBack(page)
  await expect(loginScreen(page)).toBeVisible()
})

test('a session that ended sends the person to sign in, not to a dead end', async ({ page, context }) => {
  await account(context, 'het')
  await page.goto('cai-dat')
  await expect(page.getByLabel('Tên hiển thị')).toHaveValue('Ten het')
  await signOut(context)
  await page.getByLabel('Tên hiển thị').fill('Khac')
  await page.getByRole('button', { name: 'Lưu thay đổi' }).click()
  await expect(loginScreen(page)).toBeVisible()
})

test('a sign-up form left open does not hide that another tab signed in', async ({ page, context }) => {
  const a = await account(context, 'mo')
  await signOut(context)
  await page.goto('dang-nhap')
  await expect(loginScreen(page)).toBeVisible()
  await signIn(context, a)
  await comeBack(page)
  await expect(inbox(page)).toBeVisible()
})

test('Google: cancel, new account, sign out, another account, first one again', async ({ page }) => {
  const google = async (who: string) => {
    await page.goto('dang-nhap')
    await page.getByRole('button', { name: /Google/ }).click()
    await page.getByRole('link', { name: who }).click()
  }
  await google('Cancel')
  await expect(loginScreen(page)).toBeVisible()
  await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toBeVisible()

  for (const who of ['Nam Google', 'Hoa Google']) {
    await google(who)
    await expect(page.getByLabel('Tên hiển thị')).toHaveValue(who)
    await page.getByLabel('Username', { exact: true }).fill(newName('gg'))
    await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Chào 2027' })).toBeVisible()
    await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click()
    await page.getByRole('button', { name: 'Tạo link của tôi' }).click()
    await page.getByRole('button', { name: 'Mở hộp thư' }).click()
    await expect(inbox(page)).toBeVisible()
    await page.goto('cai-dat')
    await expect(page.getByLabel('Tên hiển thị')).toHaveValue(who)
    await page.getByRole('button', { name: 'Đăng xuất' }).click()
    await expect(page.getByRole('button', { name: 'Tôi đã có tài khoản' })).toBeVisible()
  }
  await google('Nam Google')
  await expect(inbox(page)).toBeVisible()
  await page.goto('cai-dat')
  await expect(page.getByLabel('Tên hiển thị')).toHaveValue('Nam Google')
})

test('Google: picking the wrong account can be undone before the wizard is finished', async ({ page }) => {
  await page.goto('dang-nhap')
  await page.getByRole('button', { name: /Google/ }).click()
  await page.getByRole('link', { name: 'Lan Google' }).click()
  await expect(page.getByLabel('Tên hiển thị')).toHaveValue('Lan Google')
  await page.getByRole('button', { name: 'Đổi tài khoản' }).click()
  await expect(loginScreen(page)).toBeVisible()
})

test('deleting an account ends it in the other tab too', async ({ page, context }) => {
  const a = await account(context, 'xoa')
  const other = await context.newPage()
  await other.goto('hop-thu')
  await expect(inbox(other)).toBeVisible()
  await page.goto('cai-dat')
  await page.getByRole('button', { name: 'Xóa tài khoản' }).click()
  await page.getByLabel('Nhập mật khẩu để xác nhận').fill(PASSWORD)
  await page.getByRole('button', { name: 'Xóa vĩnh viễn' }).click()
  await expect(page.getByRole('button', { name: 'Tôi đã có tài khoản' })).toBeVisible()
  await comeBack(other)
  await expect(loginScreen(other)).toBeVisible()
  expect((await signIn(context, a)).status()).toBe(401)
})

test('from an ordinary account to the admin page and out again', async ({ page, context }) => {
  const out = execFileSync('go', ['run', './cmd/dear2027', 'admin', 'password'], {
    cwd: '../backend', env: { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL }, encoding: 'utf8',
  })
  const password = out.match(/password: (\S+)/)![1]
  await account(context, 'thuong')
  await page.goto('quan-tri')
  await page.getByRole('button', { name: 'Đổi tài khoản' }).click()
  await fillLogin(page, 'admin', password)
  await expect(page.getByRole('heading', { name: 'Quản trị' })).toBeVisible()
  await page.getByRole('button', { name: 'Đăng xuất' }).click()
  await expect(page.getByRole('button', { name: 'Tôi đã có tài khoản' })).toBeVisible()
  await page.goto('quan-tri')
  await expect(loginScreen(page)).toBeVisible()
})

test('a forgotten password: the link from the email sets a new one, once', async ({ page, context, browser }) => {
  const username = await account(context, 'quen')
  await page.goto('hop-thu')
  await expect(inbox(page)).toBeVisible()

  const phone = await browser.newContext({ baseURL: `${ORIGIN}/dear2027/` })
  const p = await phone.newPage()
  await p.goto('dang-nhap')
  await p.getByRole('button', { name: 'Quên mật khẩu?' }).click()
  await expect(p.getByRole('heading', { name: 'Quên mật khẩu?' })).toBeVisible()
  await p.getByLabel('Username', { exact: true }).fill(username)
  await p.getByLabel('Email').fill(`${username}@example.com`)
  await p.getByRole('checkbox').click()
  await p.getByRole('button', { name: 'Gửi link cho tôi' }).click()
  await expect(p.getByRole('heading', { name: 'Bạn kiểm tra email nhé' })).toBeVisible()

  let text = ''
  await expect.poll(async () => {
    const mails: { to: string[]; text: string }[] = await (await phone.request.get('http://localhost:8791/emails')).json()
    return (text = mails.find((m) => m.to[0] === `${username}@example.com`)?.text ?? '')
  }).toContain(username)
  const link = text.match(/http\S+/)![0]
  await p.goto(link)
  await p.getByLabel('Mật khẩu mới').fill('ngan')
  await expect(p.getByText('Mật khẩu cần ít nhất 8 ký tự.')).toBeVisible()
  await p.getByLabel('Mật khẩu mới').fill('matkhaumoi2027')
  await p.getByRole('button', { name: 'Lưu mật khẩu mới' }).click()
  await expect(p.getByText('Đã đặt mật khẩu mới.')).toBeVisible()
  await fillLogin(p, username, 'matkhaumoi2027')
  await expect(inbox(p)).toBeVisible()

  await comeBack(page)
  await expect(loginScreen(page)).toBeVisible()

  await p.goto(link)
  await p.getByLabel('Mật khẩu mới').fill('matkhaumoi2028')
  await p.getByRole('button', { name: 'Lưu mật khẩu mới' }).click()
  await expect(p.getByRole('heading', { name: 'Link không dùng được' })).toBeVisible()
  await phone.close()
})
