import { createContext, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'

type Theme = 'day' | 'night'
const KEY = 'dear2027.theme'

function readChoice(): Theme | null {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'day' || v === 'night' ? v : null
  } catch {
    return null
  }
}

const Ctx = createContext<{ choice: Theme | null; choose: (t: Theme) => void }>({ choice: null, choose: () => {} })

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [choice, setChoice] = useState(readChoice)
  const value = useMemo(
    () => ({
      choice,
      choose(t: Theme) {
        setChoice(t)
        try {
          localStorage.setItem(KEY, t)
        } catch {
          // Trình duyệt chặn lưu trữ: vẫn đổi theme cho lần mở này.
        }
      },
    }),
    [choice],
  )
  return <Ctx value={value}>{children}</Ctx>
}

/** Người dùng đã chọn thì theo lựa chọn đó. Chưa chọn thì theo mặc định của màn, đi từ tối sang sáng. */
export function useTheme(defaultTheme: Theme) {
  const { choice, choose } = useContext(Ctx)
  const theme = choice ?? defaultTheme
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', theme === 'day' ? '#FFFBEA' : '#23050A')
  }, [theme])
  return { day: theme === 'day', flip: () => choose(theme === 'day' ? 'night' : 'day') }
}
