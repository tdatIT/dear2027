import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError } from '../api/client'
import type { InboxMessage } from '../api/types'

export type ReaderStatus = 'idle' | 'loading' | 'playing' | 'error' | 'done'
interface Clip {
  src: string
  /** Loudness of the audio, 30 samples a second. Empty when the file cannot be read. */
  levels: number[]
}

const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='
const BARS = 27

// One shared audio element: phones only play sound on an element that was started by a tap once.
let audio: HTMLAudioElement | null = null
const player = () => (audio ??= new Audio())

/** Call this inside the tap on the listen button. */
export function unlockAudio() {
  const a = player()
  a.src = SILENCE
  a.play().catch(() => {})
  try {
    speechSynthesis.getVoices()
    speechSynthesis.speak(new SpeechSynthesisUtterance(''))
  } catch {
    // The device has no voice.
  }
}

async function levelsOf(data: ArrayBuffer): Promise<number[]> {
  const buffer = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(data)
  const samples = buffer.getChannelData(0)
  const size = Math.floor(buffer.sampleRate / 30)
  const out: number[] = []
  for (let i = 0; i < samples.length; i += size) {
    let sum = 0
    const end = Math.min(i + size, samples.length)
    for (let j = i; j < end; j++) sum += samples[j] ** 2
    out.push(Math.sqrt(sum / (end - i)))
  }
  const peak = Math.max(...out, 0.001)
  return out.map((v) => v / peak)
}

async function loadClip(id: string): Promise<Clip> {
  const { url } = await api.audio(id)
  try {
    const data = await (await fetch(url)).arrayBuffer()
    const src = URL.createObjectURL(new Blob([data], { type: 'audio/mpeg' }))
    return { src, levels: await levelsOf(data).catch(() => []) }
  } catch {
    // The audio store does not let scripts read the file: it still plays, only the real waveform is missing.
    return { src: url, levels: [] }
  }
}

/** Where each word ends, as a share of the duration, estimated from the length of the words. */
export function wordMarks(words: string[]): number[] {
  const weights = words.map((w) => w.length + 1.5 + (/[,.?!…:;]$/.test(w) ? 3 : 0))
  const total = weights.reduce((a, b) => a + b, 0)
  let sum = 0
  return weights.map((w) => (sum += w) / total)
}

async function vietnameseVoice(): Promise<SpeechSynthesisVoice | undefined> {
  if (typeof speechSynthesis === 'undefined') return undefined
  const find = () => speechSynthesis.getVoices().find((v) => /^vi/i.test(v.lang))
  if (speechSynthesis.getVoices().length === 0)
    await new Promise<void>((r) => {
      speechSynthesis.addEventListener('voiceschanged', () => r(), { once: true })
      setTimeout(r, 1000)
    })
  return find()
}

export function useReader(questions: InboxMessage[], tts: boolean) {
  const [index, setIndex] = useState(0)
  const [word, setWord] = useState(-1)
  const [status, setStatus] = useState<ReaderStatus>('idle')
  const [device, setDevice] = useState(false)
  const [error, setError] = useState('')
  const [mute, setMute] = useState(false)
  const run = useRef(0)
  const timer = useRef(0)
  const frame = useRef(0)
  const clips = useRef(new Map<string, Promise<Clip>>())
  const bars = useRef<(HTMLSpanElement | null)[]>([])
  const at = useRef(-1)

  const mark = (n: number) => {
    if (at.current !== n) setWord((at.current = n))
  }
  const halt = useCallback(() => {
    run.current++
    clearTimeout(timer.current)
    cancelAnimationFrame(frame.current)
    if (audio) {
      audio.pause()
      audio.onended = audio.onerror = null
    }
    try {
      speechSynthesis.cancel()
    } catch {
      // The device has no voice.
    }
  }, [])
  useEffect(() => {
    const saved = clips.current
    return () => {
      halt()
      for (const c of saved.values()) c.then((x) => x.src.startsWith('blob:') && URL.revokeObjectURL(x.src), () => {})
      saved.clear()
    }
  }, [halt])

  const clip = (id: string) => {
    const known = clips.current.get(id)
    if (known) return known
    const made = loadClip(id)
    clips.current.set(id, made)
    made.catch(() => clips.current.delete(id))
    return made
  }

  const play = useCallback(
    async (i: number, useDevice: boolean, from = -1) => {
      halt()
      const mine = run.current
      const live = () => mine === run.current
      const q = questions[i]
      if (!q) return
      const words = q.body.split(/\s+/)
      setIndex(i)
      mark(from)
      setError('')
      setDevice(false)

      const finish = () => {
        if (!live()) return
        cancelAnimationFrame(frame.current)
        mark(words.length)
        timer.current = window.setTimeout(() => {
          if (!live()) return
          if (i + 1 < questions.length) void play(i + 1, useDevice)
          else setStatus('done')
        }, 900)
      }

      if (!useDevice && tts) {
        setStatus('loading')
        let c: Clip | null = null
        try {
          c = await clip(q.id)
        } catch (e) {
          if (!live()) return
          const code = e instanceof ApiError ? e.code : ''
          if (code !== 'tts_unavailable' && code !== 'tts_daily_limit') {
            setError(code === 'network' ? 'Bạn kiểm tra mạng rồi bấm thử lại nhé.' : 'Bạn bấm thử lại, hoặc dùng giọng có sẵn của máy nhé.')
            setStatus('error')
            return
          }
        }
        if (!live()) return
        if (c) {
          const { src, levels } = c
          const a = player()
          const marks = wordMarks(words)
          a.src = src
          a.onended = finish
          a.onerror = () => {
            if (!live()) return
            clips.current.delete(q.id)
            setError('Bạn kiểm tra mạng rồi bấm thử lại nhé.')
            setStatus('error')
          }
          const draw = () => {
            if (!live()) return
            const share = a.duration > 0 ? a.currentTime / a.duration : 0
            const next = marks.findIndex((m) => share < m)
            mark(next < 0 ? words.length - 1 : next)
            if (levels.length)
              bars.current.forEach((el, n) => {
                const late = Math.abs(n - (BARS - 1) / 2) * 0.7
                const level = levels[Math.floor(a.currentTime * 30 - late)] ?? 0
                if (el) el.style.transform = `scaleY(${(0.18 + 0.82 * level).toFixed(3)})`
              })
            frame.current = requestAnimationFrame(draw)
          }
          try {
            await a.play()
          } catch {
            // Opened directly, the browser does not allow sound yet: wait for a tap.
            if (live()) setStatus('idle')
            return
          }
          if (!live()) return
          setStatus('playing')
          draw()
          const after = questions[i + 1]
          if (after) clip(after.id).catch(() => {})
          return
        }
      }

      setStatus('loading')
      const voice = await vietnameseVoice()
      if (!live()) return
      if (!voice) {
        setMute(true)
        setError('Máy này chưa có giọng đọc tiếng Việt.')
        setStatus('error')
        return
      }
      const start = Math.max(from, 0)
      const spoken = words.slice(start)
      const u = new SpeechSynthesisUtterance(spoken.join(' '))
      u.voice = voice
      u.lang = voice.lang
      let bounded = false
      u.onboundary = (e) => {
        if (!live() || e.name !== 'word') return
        bounded = true
        mark(start + spoken.join(' ').slice(0, e.charIndex).split(' ').length - 1)
      }
      u.onend = finish
      u.onerror = (e) => {
        if (!live()) return
        if (e.error === 'not-allowed') return setStatus('idle')
        setError('Bạn bấm thử lại nhé.')
        setStatus('error')
      }
      // Many voices do not report each word: estimate until a real mark arrives.
      const tick = (n: number) => {
        if (!live() || bounded || n >= words.length) return
        mark(n)
        timer.current = window.setTimeout(() => tick(n + 1), /[,.?!]$/.test(words[n]) ? 560 : 310)
      }
      u.onstart = () => live() && tick(start)
      setDevice(true)
      setStatus('playing')
      speechSynthesis.speak(u)
    },
    [questions, tts, halt],
  )

  const pause = () => {
    // This question is finished but the next has not started: resuming goes to the next one.
    halt()
    setStatus('idle')
  }
  const resume = () => {
    const words = questions[index]?.body.split(/\s+/).length ?? 0
    if (status === 'done') return void play(0, device)
    if (status === 'error') return void play(index, false)
    if (at.current >= words) return void play(index + 1 < questions.length ? index + 1 : 0, device)
    void play(index, device, device ? at.current : -1)
  }
  return { index, word, status, device, error, mute, bars, play, pause, resume, halt }
}
