import { useState } from 'react'
import { copyText } from '../lib/util'
import { Link } from './icons'
import { Alert } from './ui'

export function CopyLink({ url, className = '' }: { url: string; className?: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle')
  return (
    <>
      <button type="button" className={`btn flex-none ${className}`} onClick={async () => setState((await copyText(url)) ? 'done' : 'failed')}>
        {state === 'done' ? 'Đã sao chép link' : 'Sao chép link'}<Link />
      </button>
      {state === 'failed' && <Alert>Trình duyệt này không cho sao chép. Link của bạn: <span className="break-all select-all">{url}</span></Alert>}
    </>
  )
}
