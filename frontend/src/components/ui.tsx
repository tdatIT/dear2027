import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import type { AvatarColor } from '../api/types'
import { COLORS, initial } from '../lib/util'
import { Google } from './icons'

export const Heading = ({ title, children }: { title: ReactNode; children?: ReactNode }) => (
  <div className="flex flex-col gap-3">
    <h1 className="h1">{title}</h1>
    {children && <p className="lead">{children}</p>}
  </div>
)

export const Panel = ({ gap = 16, children, onSubmit }: { gap?: number; children: ReactNode; onSubmit?: () => void }) =>
  onSubmit ? (
    <form className="glass panel" style={{ gap }} noValidate onSubmit={(e) => { e.preventDefault(); onSubmit() }}>{children}</form>
  ) : (
    <div className="glass panel" style={{ gap }}>{children}</div>
  )

export const Alert = ({ children }: { children?: ReactNode }) =>
  children ? <p role="alert" className="text-sm leading-[1.45] font-bold">{children}</p> : null

export const Notice = ({ children }: { children: ReactNode }) => (
  <p className="rounded-[18px] px-4 py-3.5 text-[15px] leading-[1.45] text-pretty" style={{ background: 'var(--ans)', color: 'var(--sf-ink)' }}>{children}</p>
)

export const Field = ({ label, id, ...input }: { label: string; id: string } & ComponentProps<'input'>) => (
  <>
    <label htmlFor={id} className="label">{label}</label>
    <input id={id} type="text" className="field" {...input} />
  </>
)

export const UsernameField = (props: Omit<ComponentProps<typeof Field>, 'label' | 'onChange'> & { onText: (s: string) => void }) => {
  const { onText, ...rest } = props
  return (
    <Field label="Username" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={49} onChange={(e) => onText(e.target.value.toLowerCase())} {...rest} />
  )
}

/** Ảnh của chủ hộp thư. Chưa có ảnh, hoặc ảnh không tải được, thì hiện chữ cái trên nền màu. */
export function Avatar({ name, color, src }: { name: string; color: AvatarColor; src?: string }) {
  const [broken, setBroken] = useState<string>()
  if (src && src !== broken) {
    return <img src={src} alt="" width={60} height={60} onError={() => setBroken(src)} className="size-[60px] flex-none rounded-full object-cover" style={{ background: COLORS[color].bg }} />
  }
  return (
    <span
      aria-hidden="true"
      className="flex size-[60px] flex-none items-center justify-center rounded-full text-[26px] font-extrabold"
      style={{ background: COLORS[color].bg, color: COLORS[color].ink, boxShadow: 'inset 0 2px 2px rgba(255,255,255,.5)' }}
    >
      {initial(name)}
    </span>
  )
}

export function Swatch({ bg, label, on, onPick, outlined }: { bg: string; label: string; on: boolean; onPick: () => void; outlined?: boolean }) {
  return (
    <button type="button" aria-label={label} aria-pressed={on} onClick={onPick} className="flex size-12 items-center justify-center rounded-full border-[3px]" style={{ borderColor: on ? 'currentColor' : 'transparent' }}>
      <span className="block size-[34px] rounded-full" style={{ background: bg, border: outlined ? '1px solid var(--line)' : undefined }} />
    </button>
  )
}

export const ColorPicker = ({ value, onChange }: { value: AvatarColor; onChange: (c: AvatarColor) => void }) => (
  <div role="group" aria-label="Màu đại diện" className="flex gap-1.5">
    {(Object.keys(COLORS) as AvatarColor[]).map((c) => (
      <Swatch key={c} bg={COLORS[c].bg} label={COLORS[c].label} on={c === value} onPick={() => onChange(c)} />
    ))}
  </div>
)

export const SwitchRow = ({ title, note, on, onToggle, disabled }: { title: string; note: string; on: boolean; onToggle: () => void; disabled?: boolean }) => (
  <div className="surface flex items-center gap-3.5 rounded-[22px] p-4">
    <div className="flex flex-1 flex-col gap-1">
      <strong className="text-[17px] leading-normal">{title}</strong>
      <span className="text-sm leading-[1.45]" style={{ color: 'var(--mute)' }}>{note}</span>
    </div>
    <button type="button" role="switch" aria-label={title} aria-checked={on} disabled={disabled} onClick={onToggle} className="h-11 w-16 flex-none py-[5px]">
      <span className="block h-[34px] w-16 rounded-full p-[3px]" style={{ background: on ? 'var(--acc)' : 'var(--off)' }}>
        <span className="block h-7 w-9 rounded-full bg-white transition-[margin] duration-300" style={{ marginLeft: on ? 22 : 0, boxShadow: '0 2px 6px rgba(50,8,10,.3)' }} />
      </span>
    </button>
  </div>
)

export const Divider = () => (
  <div className="flex items-center gap-3 text-sm font-bold">
    <span className="h-px flex-1" style={{ background: 'var(--track)' }} />
    hoặc
    <span className="h-px flex-1" style={{ background: 'var(--track)' }} />
  </div>
)

export const GoogleButton = ({ onClick, children = 'Tiếp tục với Google' }: { onClick: () => void; children?: ReactNode }) => (
  <button type="button" className="btn-google" onClick={onClick}><Google />{children}</button>
)

/** Hộp thoại dưới cùng, dùng thẻ dialog của trình duyệt nên có sẵn khóa tiêu điểm và phím Esc. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current
    if (el && !el.open) el.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && ref.current?.close()}
      className="m-auto mb-5 w-[calc(100%-40px)] max-w-[480px] rounded-[34px] backdrop:bg-black/50 min-[700px]:mb-auto"
      style={{ background: 'var(--sf)', color: 'var(--sf-ink)' }}
    >
      <div className="flex flex-col gap-3 p-6">
        <strong className="text-xl font-extrabold">{title}</strong>
        {children}
      </div>
    </dialog>
  )
}
