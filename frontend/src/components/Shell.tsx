import type { ReactNode } from 'react'
import { useTheme } from '../theme'
import { CountdownBubble } from './Countdown'
import { Fireworks } from './Fireworks'
import { Back, Moon, Sun } from './icons'

const NIGHTS = [['#23050A', '#4A0C14'], ['#2E070C', '#5C0F18'], ['#3D0A10', '#74141E']]
const BURST = 'M0-16V-38M0 16V38M-16 0H-38M16 0H38M-11-11L-26-26M11 11L26 26M11-11L26-26M-11 11L-26 26'
const EASE = 'opacity .8s cubic-bezier(.22,.61,.36,1), fill .8s cubic-bezier(.22,.61,.36,1)'

interface Props {
  theme: 'day' | 'night'
  /** Brightness of the night background, 0 is the darkest. */
  level?: 0 | 1 | 2
  /** Opening screen: the daytime waves are paler. */
  hero?: boolean
  burst?: boolean
  back?: () => void
  /** Shown at the left of the top row. */
  start?: ReactNode
  progress?: { at: number; of: number; unit?: string }
  /** 'bar': the top row. 'float': only two floating buttons in the corners. 'none': the screen places its own buttons. */
  top?: 'bar' | 'float' | 'none'
  fit?: boolean
  children: ReactNode | ((controls: ReactNode) => ReactNode)
}

export function Shell({ theme, level = 0, hero, burst, back, start, progress, top = 'bar', fit, children }: Props) {
  const { day, flip } = useTheme(theme)
  const [skyA, skyB] = NIGHTS[level]
  const [w1, w2, w3] = day && hero ? ['#FDE6BC', '#FAD3A6', '#F2A583'] : ['var(--w1)', 'var(--w2)', 'var(--w3)']
  const label = day ? 'Đổi sang theme tối' : 'Đổi sang theme sáng'
  const controls = (
    <div className="relative z-10 flex flex-none items-center gap-2.5">
      <CountdownBubble />
      <button type="button" aria-label={label} title={label} onClick={flip} className="glass round">
        {day ? <Moon size={22} /> : <Sun size={22} />}
      </button>
    </div>
  )
  return (
    <div className={`relative min-h-dvh overflow-x-clip ${fit ? 'fit' : ''}`} style={{ color: 'var(--ink)' }}>
      <div aria-hidden="true" className="absolute inset-0 overflow-hidden">
        <div className="absolute inset-0" style={{ background: `linear-gradient(180deg, ${skyA}, ${skyB})` }} />
        <div className="absolute inset-0" style={{ background: 'linear-gradient(180deg, #FFFBEA, #FFECB5)', opacity: day ? 1 : 0, transition: EASE }} />
        <svg viewBox="0 0 400 400" preserveAspectRatio="none" className="absolute bottom-0 left-0 h-[52%] w-full">
          <path d="M0 120C70 40 140 60 210 120S340 190 400 90V400H0z" style={{ fill: w1, transition: EASE }} />
          <path d="M0 210C80 130 150 170 220 210S340 260 400 180V400H0z" style={{ fill: w2, transition: EASE }} />
        </svg>
        {burst && (
          <svg viewBox="0 0 390 300" fill="none" stroke="var(--burst)" strokeWidth="3" strokeLinecap="round" className="absolute top-0 left-1/2 w-full max-w-[820px] -translate-x-1/2 md:top-[-30px]">
            <path d={BURST} transform="translate(90 62) scale(0.6)" />
            <path d={BURST} transform="translate(155 26) scale(0.45)" />
            <path d={BURST} transform="translate(212 64) scale(0.4)" />
          </svg>
        )}
        {burst && <Fireworks />}
        <svg viewBox="0 0 400 400" preserveAspectRatio="none" className="absolute bottom-0 left-0 h-[52%] w-full">
          <path d="M0 300C90 230 170 260 240 295S350 330 400 270V400H0z" style={{ fill: w3, transition: EASE }} />
        </svg>
      </div>
      <main
        className={`relative z-[2] mx-auto flex max-w-[820px] flex-col gap-6 ${fit ? 'fit' : 'min-h-dvh'}`}
        style={{ padding: 'var(--pad)', paddingBottom: 'max(24px, env(safe-area-inset-bottom))' }}
      >
        {top === 'bar' && (
          <div className="relative z-10 mx-auto flex w-full items-center gap-4" style={{ maxWidth: 'var(--top-w)' }}>
            {back && (
              <button type="button" aria-label="Quay lại" onClick={back} className="glass round">
                <Back />
              </button>
            )}
            {start}
            {progress && (
              <>
                <div role="img" aria-label={`${progress.unit ?? 'Bước'} ${progress.at} trên ${progress.of}`} className="flex flex-1 gap-1.5">
                  {Array.from({ length: Math.min(progress.of, 12) }, (_, i) => (
                    <span
                      key={i}
                      className="h-1.5 flex-1 rounded-full"
                      style={{ background: 'var(--ink)', opacity: i < Math.ceil((progress.at / progress.of) * Math.min(progress.of, 12)) ? 1 : 0.28 }}
                    />
                  ))}
                </div>
                <span className="min-w-7 text-right text-sm font-bold">{progress.at}/{progress.of}</span>
              </>
            )}
            <div className="ml-auto">{controls}</div>
          </div>
        )}
        {top === 'float' && <div className="absolute top-6 right-5 z-10 min-[700px]:top-10 min-[700px]:right-12">{controls}</div>}
        {typeof children === 'function' ? children(controls) : children}
      </main>
    </div>
  )
}

export const Blank = ({ theme = 'day' }: { theme?: 'day' | 'night' }) => (
  <Shell theme={theme} top="none"><span role="status" className="sr-only">Đang tải</span></Shell>
)
