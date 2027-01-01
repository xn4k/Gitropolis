import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
export default defineConfig({
  plugins: [vue()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4178',
        changeOrigin: true,
        configure: (proxy) =>
          proxy.on('proxyReq', (req, source) => {
            if (source.headers.origin === 'http://127.0.0.1:5173' && source.headers.host === '127.0.0.1:5173')
              req.setHeader('Origin', 'http://127.0.0.1:4178')
            else req.removeHeader('Origin')
          }),
      },
    },
  },
  build: { chunkSizeWarningLimit: 700 },
})
