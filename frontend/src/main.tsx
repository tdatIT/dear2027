import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './index.css'

// Few cores or little RAM: no frosted glass, use a solid background.
const memory = (navigator as { deviceMemory?: number }).deviceMemory
if ((memory !== undefined && memory <= 2) || navigator.hardwareConcurrency <= 2) document.documentElement.classList.add('solid')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
