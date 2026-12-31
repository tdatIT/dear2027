export interface Dial {
  name: string
  short: string
  date: string
  big: string
  sub: string
  arc: number
}

const TARGETS = [
  { name: 'Năm mới 2027', short: 'năm mới 2027', date: 'Thứ Sáu 1/1/2027', from: '2026-01-01T00:00:00+07:00', at: '2027-01-01T00:00:00+07:00' },
  { name: 'Tết Đinh Mùi', short: 'Tết Đinh Mùi', date: 'Thứ Bảy 6/2/2027', from: '2026-02-17T00:00:00+07:00', at: '2027-02-06T00:00:00+07:00' },
]
const two = (n: number) => String(n).padStart(2, '0')

/** `near` is the closest date still to come, or null when both have passed. */
export function countdown(now: number) {
  let near: { value: number; unit: string; arc: number; label: string } | null = null
  const dials: Dial[] = TARGETS.map((t) => {
    const from = Date.parse(t.from)
    const at = Date.parse(t.at)
    const s = Math.max(0, Math.ceil((at - now) / 1000))
    const d = Math.floor(s / 86400)
    const h = Math.floor(s / 3600) % 24
    const m = Math.floor(s / 60) % 60
    const clock = `${two(h)}:${two(m)}:${two(s % 60)}`
    const arc = Math.min(1, Math.max(0, (now - from) / (at - from))) * 100
    if (s > 0 && !near) {
      const [value, unit] = d ? [d, 'ngày'] : h ? [h, 'giờ'] : [Math.max(m, 1), 'phút']
      near = { value: value as number, unit: unit as string, arc, label: `Còn ${value} ${unit} đến ${t.short}. Xem đếm ngược` }
    }
    return { name: t.name, short: t.short, date: t.date, arc, big: s === 0 ? 'Đã đến!' : d ? `${d} ngày` : clock, sub: s === 0 ? 'Chúc mừng!' : d ? clock : '' }
  })
  return { near: near as { value: number; unit: string; arc: number; label: string } | null, dials }
}
