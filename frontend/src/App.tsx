import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { lazy, Suspense, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { ApiError } from './api/client'
import { useMe } from './api/hooks'
import type { Me } from './api/types'
import { Blank, Shell } from './components/Shell'
import { Heading, Panel } from './components/ui'
import Landing from './pages/Landing'
import NotFound from './pages/NotFound'
import Sender from './pages/Sender'
import { ThemeProvider } from './theme'

const Register = lazy(() => import('./pages/Register'))
const Login = lazy(() => import('./pages/Login'))
const Inbox = lazy(() => import('./pages/Inbox'))
const Listen = lazy(() => import('./pages/Listen'))
const ShareImage = lazy(() => import('./pages/ShareImage'))
const Settings = lazy(() => import('./pages/Settings'))
const Admin = lazy(() => import('./pages/Admin'))
const Privacy = lazy(() => import('./pages/Privacy'))

const client = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, e) => count < 2 && (!(e instanceof ApiError) || e.code === 'network' || e.code === 'internal'),
      refetchOnWindowFocus: false,
    },
  },
})

/** Màn chỉ dành cho chủ hộp thư. */
function Owner({ children }: { children: (me: Me) => ReactNode }) {
  const { data: me, isPending, error, refetch } = useMe()
  if (isPending) return <Blank />
  if (error)
    return (
      <Shell theme="day">
        <section className="screen">
          <Heading title="Chưa mở được hộp thư">{error.message}</Heading>
          <Panel><button type="button" className="btn" onClick={() => refetch()}>Thử lại</button></Panel>
        </section>
      </Shell>
    )
  if (!me) return <Navigate to="/dang-nhap" replace />
  if (!me.profile.onboarded) return <Navigate to="/dang-ky?google=tiep" replace />
  return children(me)
}

export default function App() {
  return (
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <BrowserRouter basename="/dear2027">
          <Suspense fallback={<div className="min-h-dvh" />}>
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/dang-ky" element={<Register />} />
              <Route path="/dang-nhap" element={<Login />} />
              <Route path="/hop-thu" element={<Owner>{(me) => (me.is_admin ? <Navigate to="/quan-tri" replace /> : <Inbox me={me} />)}</Owner>} />
              <Route path="/hop-thu/nghe" element={<Owner>{() => <Listen />}</Owner>} />
              <Route path="/hop-thu/anh/:id" element={<Owner>{(me) => <ShareImage me={me} />}</Owner>} />
              <Route path="/cai-dat" element={<Owner>{(me) => <Settings me={me} />}</Owner>} />
              <Route path="/quan-tri" element={<Owner>{(me) => (me.is_admin ? <Admin /> : <NotFound />)}</Owner>} />
              <Route path="/rieng-tu" element={<Privacy />} />
              <Route path="/u/:slug/*" element={<Sender />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </ThemeProvider>
    </QueryClientProvider>
  )
}
