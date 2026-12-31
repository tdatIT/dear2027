import { useEffect, useState } from 'react'
import { countdown, type Dial } from '../lib/countdown'
import { Close } from './icons'

const ARC = 'M44.95 175.05A92 92 0 1 1 175.05 175.05'
const TICKS = 'M37.7 133.5L42.5 131.9M34.9 98.1L39.9 98.9M48.5 65.3L52.6 68.3M75.5 42.3L77.8 46.7M110 34L110 39M144.5 42.3L142.2 46.7M171.5 65.3L167.4 68.3M185.1 98.1L180.1 98.9M182.3 133.5L177.5 131.9'

function DialView({ dial }: { dial: Dial }) {
  return (
    <div role="timer" aria-label={`${dial.name}, ${dial.date}`} className="relative mx-auto h-[218px] w-[252px] max-w-full">
      <svg aria-hidden="true" viewBox="0 0 220 190" fill="none" strokeLinecap="round" className="absolute inset-0 size-full">
        <path d={ARC} stroke="var(--track)" strokeWidth="13" />
        <path d={ARC} pathLength="100" stroke="var(--acc)" strokeWidth="13" strokeDasharray={`${dial.arc.toFixed(2)} 200`} />
        <path d={TICKS} stroke="var(--acc)" strokeWidth="2.5" />
        <g style={{ transform: `rotate(${(135 + 2.7 * dial.arc).toFixed(2)}deg)`, transformOrigin: '110px 110px' }}>
          <circle cx="202" cy="110" r="4" fill="var(--knob)" />
        </g>
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-[5px] pt-6 text-center">
        <span className="text-[15px] leading-normal font-bold">{dial.name}</span>
        <strong className="text-[31px] leading-[1.1] font-black tabular-nums">{dial.big}</strong>
        {dial.sub && <span className="text-[17px] leading-[1.2] font-extrabold tabular-nums">{dial.sub}</span>}
        <span className="text-sm font-bold">{dial.date}</span>
      </div>
    </div>
  )
}

/** Countdown bubble. Hides itself once both New Year and Tet have passed. */
export function CountdownBubble() {
  const [open, setOpen] = useState(false)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const clock = setInterval(() => {
      const t = Date.now()
      setNow((prev) => (open || Math.floor(t / 60000) !== Math.floor(prev / 60000) ? t : prev))
    }, 1000)
    return () => clearInterval(clock)
  }, [open])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [open])

  const { near, dials } = countdown(now)
  if (!near && !open) return null
  return (
    <>
      {near && (
        <button
          type="button"
          aria-label={near.label}
          aria-expanded={open}
          onClick={() => { setNow(Date.now()); setOpen(!open) }}
          className="glass relative -my-[3px] flex size-[50px] flex-none flex-col items-center justify-center gap-px rounded-full"
        >
          <svg aria-hidden="true" viewBox="0 0 220 220" fill="none" strokeWidth="16" strokeLinecap="round" className="absolute top-px left-px size-[46px]">
            <path d={ARC} stroke="var(--track)" />
            <path d={ARC} pathLength="100" stroke="var(--acc)" strokeDasharray={`${near.arc.toFixed(2)} 200`} />
          </svg>
          <span className="relative text-base leading-none font-black tabular-nums">{near.value}</span>
          <span className="relative text-[11px] leading-none font-extrabold">{near.unit}</span>
        </button>
      )}
      {open && (
        <>
          <div onClick={() => setOpen(false)} className="fixed inset-0 z-40" style={{ background: 'var(--cd-scrim)' }} />
          <div
            role="dialog"
            aria-label="Đếm ngược năm mới"
            className="glass absolute top-[60px] right-0 z-50 flex w-[350px] max-w-[calc(100vw-40px)] flex-col gap-3.5 rounded-[34px] px-5 pt-[18px] pb-[22px]"
            style={{ background: 'var(--cd-bg)' }}
          >
            <div className="flex items-center justify-between">
              <strong className="text-xl font-extrabold">Đếm ngược năm mới</strong>
              <button type="button" aria-label="Đóng" autoFocus onClick={() => setOpen(false)} className="-my-1.5 -mr-2 flex size-11 items-center justify-center rounded-full">
                <Close />
              </button>
            </div>
            {dials.map((d) => <DialView key={d.name} dial={d} />)}
          </div>
        </>
      )}
    </>
  )
}
