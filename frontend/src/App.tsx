import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { lazy, Suspense, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router'
import { ApiError, session } from './api/client'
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
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'))
const ResetPassword = lazy(() => import('./pages/ResetPassword'))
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

session.lost = () => void client.invalidateQueries({ queryKey: ['me'] })

// The back button can bring back a page exactly as it was, with the messages of someone who has signed out since.
addEventListener('pageshow', (e) => {
  if (e.persisted && session.account) location.reload()
})

/** A screen only for the inbox owner. */
function Owner({ children }: { children: (me: Me) => ReactNode }) {
  const { data: me, isPending, error, refetch } = useMe()
  const { pathname, search } = useLocation()
  if (isPending) return <Blank />
  if (error && !me)
    return (
      <Shell theme="day">
        <section className="screen">
          <Heading title="Chưa mở được hộp thư">{error.message}</Heading>
          <Panel><button type="button" className="btn" onClick={() => refetch()}>Thử lại</button></Panel>
        </section>
      </Shell>
    )
  if (!me) return <Navigate to="/dang-nhap" replace state={{ from: pathname + search }} />
  if (!me.profile.onboarded || !me.username) return <Navigate to="/dang-ky?google=tiep" replace />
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
              <Route path="/quen-mat-khau" element={<ForgotPassword />} />
              <Route path="/dat-lai-mat-khau" element={<ResetPassword />} />
              <Route path="/hop-thu" element={<Owner>{(me) => (me.is_admin ? <Navigate to="/quan-tri" replace /> : <Inbox me={me} />)}</Owner>} />
              <Route path="/hop-thu/nghe" element={<Owner>{() => <Listen />}</Owner>} />
              <Route path="/hop-thu/anh/:id" element={<Owner>{(me) => <ShareImage me={me} />}</Owner>} />
              <Route path="/cai-dat" element={<Owner>{(me) => <Settings me={me} />}</Owner>} />
              <Route path="/quan-tri" element={<Owner>{(me) => <Admin me={me} />}</Owner>} />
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
