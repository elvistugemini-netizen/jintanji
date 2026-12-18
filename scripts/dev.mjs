import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'

// 一鍵啟動三個平台：API＋官網（server middleware）、前台（4174）、後台（4175）。
const viteBin = 'node_modules/vite/bin/vite.js'
if (!existsSync(viteBin)) {
  console.error('找不到 Vite，請先執行 npm install。')
  process.exit(1)
}

const apiPort = process.env.PORT || '4173'
const apiTarget = `http://localhost:${apiPort}`
const children = []

function run(name, args, extraEnv = {}) {
  const child = spawn(process.execPath, args, {
    stdio: 'inherit',
    env: { ...process.env, ...extraEnv },
  })
  child.on('exit', (code) => {
    if (code && code !== 0 && !shuttingDown) console.error(`[${name}] 程序結束，代碼 ${code}`)
  })
  children.push({ name, child })
}

let shuttingDown = false

run('api+官網', ['--env-file-if-exists=.env', 'server/index.js'])
run('前台遊戲', [viteBin, '--config', 'apps/player/vite.config.js'], { API_TARGET: apiTarget })
run('後台管理', [viteBin, '--config', 'apps/admin/vite.config.js'], { API_TARGET: apiTarget })

function shutdown() {
  if (shuttingDown) return
  shuttingDown = true
  for (const { child } of children) child.kill('SIGTERM')
  setTimeout(() => process.exit(0), 200)
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
