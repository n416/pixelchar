import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// /sdapi へのリクエストはローカルの AUTOMATIC1111 WebUI (port 7860) に中継する
export default defineConfig({
  plugins: [react()],
  server: {
    host: true, // IPv4/IPv6 両方で待ち受ける (::1 のみだと 127.0.0.1 アクセスが拒否される)
    port: 5174,
    strictPort: true,
    proxy: {
      '/sdapi': {
        target: 'http://127.0.0.1:7860',
        changeOrigin: true,
      },
      '/controlnet': {
        target: 'http://127.0.0.1:7860',
        changeOrigin: true,
      },
    },
  },
})
