import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'

const appRoot = fileURLToPath(new URL('.', import.meta.url))
const workspaceRoot = fileURLToPath(new URL('../..', import.meta.url))
const apiTarget = process.env.API_TARGET || 'http://localhost:4173'

export default defineConfig(({ command }) => ({
  root: appRoot,
  plugins: [react()],
  publicDir: command === 'serve' ? `${workspaceRoot}public` : false,
  resolve: {
    alias: {
      '@shared': `${workspaceRoot}packages/shared`,
    },
  },
  server: {
    port: Number(process.env.ADMIN_PORT || 5175),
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
