import 'dotenv/config'
import express from 'express'
import { createServer as createViteServer } from 'vite'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import apiApp from './api.js'
import { architecturePage, architecturePaths } from './architecture.js'

const isProduction = process.env.NODE_ENV === 'production'
const devPort = Number(process.env.PORT || 4173)
const apiPort = Number(process.env.API_PORT || 4000)
const officialPort = Number(process.env.OFFICIAL_PORT || 4173)
const playerPort = Number(process.env.PLAYER_PORT || 5174)
const adminPort = Number(process.env.ADMIN_PORT || 5175)
const publicDir = resolve('public')

// 三個平台共用同一份素材（遊戲圖示、品牌圖），避免各平台建置時重複複製 90MB 以上的圖檔。
function createSiteServer(distPath, { architecture = false } = {}) {
  const site = express()
  site.disable('x-powered-by')
  site.use('/assets', express.static(resolve(publicDir, 'assets'), { maxAge: '7d' }))
  site.use(express.static(distPath, { index: false }))
  if (architecture) site.get(architecturePaths, architecturePage)
  site.use(apiApp)
  site.get(/.*/, (_req, res) => res.sendFile(resolve(distPath, 'index.html')))
  return site
}

async function startDevelopment() {
  const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'custom' })
  const server = express()
  server.disable('x-powered-by')
  server.get(architecturePaths, architecturePage)
  server.use(apiApp)
  server.use(vite.middlewares)
  server.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/')) return next()
    readFile(resolve('index.html'), 'utf8')
      .then((html) => vite.transformIndexHtml(req.originalUrl, html))
      .then((html) => res.status(200).set({ 'Content-Type': 'text/html' }).end(html))
      .catch(next)
  })
  server.listen(devPort, '0.0.0.0', () => {
    console.info('金探吉開發環境已啟動（API 與官網共用此服務）：')
    console.info(`  官方網站  http://localhost:${devPort}`)
    console.info(`  前台遊戲  http://localhost:${playerPort}（npm run dev 會一併啟動）`)
    console.info(`  後台管理  http://localhost:${adminPort}（npm run dev 會一併啟動）`)
    if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) {
      console.info('管理員尚未建立。請依 README 設定 ADMIN_EMAIL 與 ADMIN_PASSWORD 後重啟。')
    }
  })
}

function startProduction() {
  const officialDist = resolve('dist')
  if (!existsSync(resolve(officialDist, 'index.html'))) {
    throw new Error('官方網站 build 不存在，請先執行 npm run build。')
  }
  const sites = [
    { label: '官方網站', port: officialPort, dist: officialDist, architecture: true },
    { label: '前台遊戲平台', port: playerPort, dist: resolve('apps/player/dist') },
    { label: '後台管理系統', port: adminPort, dist: resolve('apps/admin/dist') },
  ]
  for (const site of sites) {
    if (!existsSync(resolve(site.dist, 'index.html'))) {
      console.warn(`略過 ${site.label}：找不到 ${site.dist}，請先執行 npm run build。`)
      continue
    }
    createSiteServer(site.dist, { architecture: site.architecture }).listen(site.port, '0.0.0.0', () => {
      console.info(`${site.label}：http://localhost:${site.port}`)
    })
  }
  apiApp.listen(apiPort, '0.0.0.0', () => {
    console.info(`API 服務：http://localhost:${apiPort}`)
  })
}

async function start() {
  if (isProduction) {
    startProduction()
    return
  }
  await startDevelopment()
}

start().catch((error) => {
  console.error('Application startup failed:', error)
  process.exitCode = 1
})
