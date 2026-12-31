import { useEffect, useState } from 'react'
import { copyText, download } from '../lib/util'
import { Art } from './Art'
import { Arrow } from './icons'
import { Shell } from './Shell'
import { Heading, Panel } from './ui'

/** Mã khôi phục chỉ hiện một lần, sau khi đăng ký hoặc đặt lại mật khẩu. */
export function Recovery({ code, onDone }: { code: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false)
  const [saved, setSaved] = useState(false)
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    addEventListener('beforeunload', warn)
    return () => removeEventListener('beforeunload', warn)
  }, [])
  const save = () => {
    const text = `Mã khôi phục Dear2027: ${code}\r\nDùng mã này để đặt lại mật khẩu. Đừng gửi cho ai.\r\n`
    download(new Blob(['\ufeff', text], { type: 'text/plain;charset=utf-8' }), 'dear2027-ma-khoi-phuc.txt')
    setSaved(true)
  }
  return (
    <Shell theme="day" level={2} top="float">
      <section className="screen">
        <div className="mt-[72px] min-[700px]:mt-0">
          <Heading title="Lưu mã khôi phục">Mã chỉ hiện một lần. Nếu quên mật khẩu, bạn chỉ có thể vào lại hộp thư bằng mã này.</Heading>
        </div>
        <Art kind="goat" />
        <Panel>
          <div className="surface rounded-[22px] px-3 py-[18px] text-center text-[25px] leading-[1.4] font-black tracking-[.06em] tabular-nums select-all max-[370px]:text-xl">{code}</div>
          <div className="flex gap-2.5">
            <button type="button" className="btn-outline flex-1" onClick={async () => setCopied(await copyText(code))}>{copied ? 'Đã sao chép' : 'Sao chép'}</button>
            <button type="button" className="btn-outline flex-1" onClick={save}>{saved ? 'Đã lưu' : 'Lưu về máy'}</button>
          </div>
          <button type="button" className="btn" onClick={onDone}>Tôi đã lưu mã<Arrow /></button>
        </Panel>
      </section>
    </Shell>
  )
}
