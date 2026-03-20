import { defineConfig } from 'vite'

export default defineConfig({
  optimizeDeps: {
    exclude: ['@dimforge/rapier2d-compat'],
  },
  server: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
    proxy: {
      '/parties': {
        target: 'http://localhost:1999',
        changeOrigin: true,
        ws: true,
      },
    },
  },
  preview: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
})
