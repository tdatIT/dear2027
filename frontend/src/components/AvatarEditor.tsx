import { useRef, useState } from 'react'
import { api, ApiError } from '../api/client'
import { useCache, useConfig } from '../api/hooks'
import type { AvatarColor, Profile } from '../api/types'
import { AVATAR_TYPES, avatarProblem, shrinkAvatar } from '../lib/avatar'
import { Alert, Avatar, ColorPicker } from './ui'

/** Profile picture. It is saved as soon as it is picked; the colour only shows without a picture and is saved with the form. */
export function AvatarEditor({ profile, name, color, onColor }: { profile: Profile; name: string; color: AvatarColor; onColor: (c: AvatarColor) => void }) {
  const cache = useCache()
  const { data: config } = useConfig()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const photo = profile.avatar_url

  const save = async (work: () => Promise<Profile>) => {
    setBusy(true)
    setError('')
    try {
      cache.setProfile(await work())
    } catch (e) {
      setError(e instanceof ApiError ? (Object.values(e.fields)[0] ?? e.message) : 'Không mở được ảnh này. Bạn chọn ảnh khác nhé.')
    } finally {
      setBusy(false)
    }
  }
  const pick = (file?: File) => {
    if (!file) return
    const problem = avatarProblem(file)
    if (problem) setError(problem)
    else void save(async () => api.uploadAvatar(await shrinkAvatar(file)))
  }
  return (
    <>
      <div className="flex items-center gap-4">
        <Avatar name={name} color={color} src={photo} />
        {photo ? <p className="text-[15px] leading-[1.45]">Ảnh này hiện trên trang nhận lời chúc của bạn.</p> : <ColorPicker value={color} onChange={onColor} />}
      </div>
      {config?.avatars_enabled && (
        <div className="flex flex-wrap gap-2.5">
          <input
            ref={input} type="file" accept={AVATAR_TYPES} hidden aria-label="Ảnh đại diện"
            onChange={(e) => { pick(e.target.files?.[0]); e.target.value = '' }}
          />
          <button type="button" className="surface min-h-12 flex-1 rounded-full px-5 text-base font-bold whitespace-nowrap" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? 'Đang lưu…' : photo ? 'Đổi ảnh' : 'Tải ảnh lên'}
          </button>
          {photo && <button type="button" className="min-h-12 px-4 text-base font-bold whitespace-nowrap" disabled={busy} onClick={() => save(api.removeAvatar)}>Gỡ ảnh</button>}
        </div>
      )}
      <Alert>{error}</Alert>
    </>
  )
}
