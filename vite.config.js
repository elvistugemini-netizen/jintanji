import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'

// 官方網站（介紹／攻略／VIP／活動＋隱私權政策／服務條款）；會員與後台分別在 apps/player、apps/admin。
export default defineConfig({
  plugins: [react()],
  resolve: {
    // 法務頁內容（/privacy、/terms）與前台共用 packages/shared/legal.js。
    alias: {
      '@shared': fileURLToPath(new URL('./packages/shared', import.meta.url)),
    },
  },
  server: {
    port: Number(process.env.OFFICIAL_PORT || 5180),
    proxy: {
      '/api': { target: process.env.API_TARGET || 'http://localhost:4173', changeOrigin: true },
    },
  },
})
