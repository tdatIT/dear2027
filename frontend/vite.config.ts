import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  base: '/dear2027/',
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    // The dev backend accepts Origin http://localhost:5173, so change neither the port nor the Origin.
    proxy: { '/dear2027/api': process.env.API_PROXY ?? 'http://localhost:8080' },
  },
})
