import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'

const appRoot = fileURLToPath(new URL('.', import.meta.url))
const workspaceRoot = fileURLToPath(new URL('../..', import.meta.url))
const apiTarget = process.env.API_TARGET || 'http://localhost:4173'

export default defineConfig(({ command }) => ({
  root: appRoot,
  plugins: [react()],
  // 開發時直接讀取共用素材目錄；建置時不複製（由伺服器統一提供 /assets），避免 90MB 素材重複三份。
  publicDir: command === 'serve' ? `${workspaceRoot}public` : false,
  resolve: {
    alias: {
      '@shared': `${workspaceRoot}packages/shared`,
    },
  },
  server: {
    port: Number(process.env.PLAYER_PORT || 5174),
    strictPort: true,
    proxy: {
      '/api': { target: apiTarget, changeOrigin: true },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
}))
