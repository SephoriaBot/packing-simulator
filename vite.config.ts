import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    // Forwards /api calls to the Vercel functions when running
    // `vercel dev --listen 3000` in a second terminal.
    proxy: {
      '/api': 'http://localhost:3000',
    },
  },
})
