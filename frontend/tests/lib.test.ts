import { avatarProblem, centerSquare } from '../src/lib/avatar.ts'
import { describe, expect, it } from 'vitest'
import { countdown } from '../src/lib/countdown.ts'
import { wordMarks } from '../src/lib/reader.ts'
import { wrap } from '../src/lib/shareImage.ts'
import { emailOk, inAppBrowser, initial, passwordOk, usernameOk } from '../src/lib/util.ts'

const at = (s: string) => countdown(Date.parse(s))

describe('đếm ngược', () => {
  it('trước năm mới thì trỏ tới 1/1/2027 theo giờ Việt Nam', () => {
    const c = at('2026-12-31T14:00:00+07:00')
    expect(c.near).toMatchObject({ value: 10, unit: 'giờ' })
    expect(c.dials[0].big).toBe('10:00:00')
    expect(c.dials[1].big).toBe('36 ngày')
  })
  it('phút cuối vẫn hiện 1 phút', () => {
    expect(at('2026-12-31T23:59:50+07:00').near).toMatchObject({ value: 1, unit: 'phút' })
  })
  it('qua năm mới thì chuyển sang Tết', () => {
    const c = at('2027-01-01T00:00:00+07:00')
    expect(c.dials[0].big).toBe('Đã đến!')
    expect(c.near).toMatchObject({ value: 36, unit: 'ngày' })
    expect(c.near?.label).toContain('Tết Đinh Mùi')
  })
  it('qua Tết thì không còn mốc nào', () => {
    const c = at('2027-02-06T00:00:01+07:00')
    expect(c.near).toBeNull()
    expect(c.dials.map((d) => d.arc)).toEqual([100, 100])
  })
})

describe('kiểm tra dữ liệu nhập', () => {
  it('username, mật khẩu', () => {
    expect(usernameOk('minh.anh_27')).toBe(true)
    expect(usernameOk('mi')).toBe(false)
    expect(usernameOk('minh.')).toBe(false)
    expect(usernameOk('Minh')).toBe(false)
    expect(passwordOk('1234567')).toBe(false)
    expect(passwordOk('12345678')).toBe(true)
  })
  it('email', () => {
    expect(['a@b.vn', 'minh.anh+tet@mail.example.com'].every(emailOk)).toBe(true)
    expect(['', 'a@b', 'a b@c.vn', 'a@@b.vn', 'a@b..vn', 'a@b.vn.'].some(emailOk)).toBe(false)
  })
  it('chữ cái đại diện lấy từ tên cuối', () => {
    expect(initial('Minh Anh')).toBe('A')
    expect(initial('đức')).toBe('Đ')
    expect(initial('  ')).toBe('B')
  })
  it('nhận ra trình duyệt nhúng', () => {
    const ios = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)'
    expect(inAppBrowser(`${ios} Mobile/15E148 Zalo iOS/600`)).toBe(true)
    expect(inAppBrowser(`${ios} Mobile/15E148 [FBAN/FBIOS]`)).toBe(true)
    expect(inAppBrowser(`${ios} Version/26.0 Mobile/15E148 Safari/604.1`)).toBe(false)
  })
})

describe('chữ', () => {
  it('ngắt dòng cho ảnh, kể cả từ quá dài', () => {
    const measure = (s: string) => s.length
    expect(wrap(measure, 'một hai ba bốn', 7)).toEqual(['một hai', 'ba bốn'])
    expect(wrap(measure, 'aaaaaaaaaa b', 4)).toEqual(['aaaa', 'aaaa', 'aa b'])
  })
  it('mốc từng từ tăng dần và kết thúc ở 1', () => {
    const m = wordMarks('Điều gì ở 2026, bạn muốn để lại?'.split(' '))
    expect(m).toEqual([...m].sort((a, b) => a - b))
    expect(m.at(-1)).toBeCloseTo(1)
  })
})

describe('ảnh đại diện', () => {
  it('chỉ nhận JPEG, PNG, WebP dưới 2 MB', () => {
    expect(avatarProblem({ type: 'image/png', size: 2 * 1024 * 1024 - 1 })).toBe('')
    expect(avatarProblem({ type: 'image/png', size: 2 * 1024 * 1024 })).toContain('dưới 2 MB')
    expect(avatarProblem({ type: 'image/svg+xml', size: 10 })).toContain('JPEG')
  })
  it('cắt phần vuông ở giữa', () => {
    expect(centerSquare(300, 100)).toEqual({ x: 100, y: 0, side: 100 })
    expect(centerSquare(100, 300)).toEqual({ x: 0, y: 100, side: 100 })
  })
})
