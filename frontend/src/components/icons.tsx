import type { ReactNode } from 'react'

const line = (body: ReactNode) =>
  function Icon({ size = 20 }: { size?: number }) {
    return (
      <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="flex-none">
        {body}
      </svg>
    )
  }

export const Arrow = line(<path d="M5 12h14M13 6l6 6-6 6" />)
export const Back = line(<path d="M15 5l-7 7 7 7" />)
export const Home = line(<path d="M4 11l8-7 8 7v9h-5.500v-5.500h-5V20H4z" />)
export const Check = line(<path d="M5 12.5l4.5 4.5L19 7.5" />)
export const Close = line(<path d="M6 6l12 12M18 6L6 18" />)
export const Link = line(<path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.6-5.6L12 7.2M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.6 5.6L12 16.8" />)
export const Send = line(<path d="M21 3L3 10.5l7 3.5 3.5 7z" />)
export const Download = line(<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14" />)
export const Heart = line(<path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.2 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z" />)
export const Question = line(<><path d="M4 5h16v11h-8l-5 4v-4H4z" /><path d="M10 9a2 2 0 1 1 2.6 1.9c-.4.2-.6.5-.6.9M12 13.7v.1" /></>)
export const Mask = line(<><path d="M3 9c3-2 6-2 9 0 3-2 6-2 9 0 0 5-2 8-5 8-2 0-3-2-4-2s-2 2-4 2c-3 0-5-3-5-8z" /><path d="M7.5 11.5H9M15 11.5h1.5" /></>)
export const Person = line(<><circle cx="12" cy="8" r="4" /><path d="M4.5 20c1-4 4-5.5 7.5-5.5s6.5 1.5 7.5 5.5" /></>)
export const Moon = line(<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.500 10.500z" />)
export const Sun = line(<><circle cx="12" cy="12" r="4.5" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" /></>)
export const Prev = line(<path d="M18 6l-8.500 6L18 18zM6 6v12" fill="currentColor" />)
export const Next = line(<path d="M6 6l8.500 6L6 18zM18 6v12" fill="currentColor" />)
export const Retry = line(<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3L20 9.4M20 4.5v4.9h-4.900" />)
export const More = line(<path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="3.500" />)

export const Play = ({ size = 24 }: { size?: number }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className="flex-none">
    <path d="M8 5.2v13.6a1 1 0 0 0 1.5.85l11-6.8a1 1 0 0 0 0-1.7l-11-6.8A1 1 0 0 0 8 5.2z" />
  </svg>
)
export const Pause = ({ size = 30 }: { size?: number }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className="flex-none">
    <rect x="6" y="4.5" width="4.3" height="15" rx="1.5" />
    <rect x="13.7" y="4.5" width="4.3" height="15" rx="1.5" />
  </svg>
)
export const Spinner = ({ size = 34 }: { size?: number }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" className="flex-none animate-spin">
    <path d="M12 3a9 9 0 1 1-9 9" />
  </svg>
)
export const Google = () => (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 48 48" className="flex-none">
    <path fill="#EA4335" d="M24 9.500c3.540 0 6.710 1.220 9.210 3.600l6.850-6.850C35.900 2.380 30.470 0 24 0 14.620 0 6.510 5.380 2.560 13.220l7.980 6.190C12.430 13.720 17.740 9.500 24 9.500z" />
    <path fill="#4285F4" d="M46.980 24.550c0-1.570-.150-3.090-.380-4.550H24v9.020h12.940c-.580 2.960-2.260 5.480-4.780 7.180l7.730 6c4.510-4.180 7.090-10.360 7.090-17.650z" />
    <path fill="#FBBC05" d="M10.530 28.590c-.480-1.450-.760-2.990-.760-4.590s.270-3.140.760-4.590l-7.980-6.190C.920 16.460 0 20.120 0 24c0 3.880.920 7.540 2.560 10.780l7.970-6.190z" />
    <path fill="#34A853" d="M24 48c6.480 0 11.930-2.130 15.890-5.810l-7.730-6c-2.150 1.450-4.920 2.300-8.160 2.300-6.260 0-11.570-4.220-13.470-9.910l-7.980 6.190C6.510 42.620 14.620 48 24 48z" />
  </svg>
)
