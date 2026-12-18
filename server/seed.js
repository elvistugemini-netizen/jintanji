import 'dotenv/config'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { db } from './database.js'

// 讓新環境的前台大廳有內容可看：從既有遊戲圖示目錄挑選各分類代表，
// 以「展示用」狀態寫入資料庫；launch_url 留空代表尚未串接遊戲供應商。
const force = process.argv.includes('--force')
const library = JSON.parse(await readFile(resolve('public/assets/game-library.json'), 'utf8'))
const categories = ['公道伯', '捕魚', '電子', '棋牌', '街機', '新品']

const existing = db.prepare('SELECT COUNT(*) AS count FROM games').get().count
if (existing > 0 && !force) {
  console.info(`資料庫已有 ${existing} 款遊戲，未寫入展示資料。若要覆寫請加上 --force。`)
  process.exit(0)
}

if (force) db.prepare('DELETE FROM games').run()

const insertGame = db.prepare(`
  INSERT INTO games (name, category, provider, artwork, description, launch_url, is_enabled, sort_order)
  VALUES (?, ?, ?, ?, ?, '', 1, ?)
`)

const picks = []
for (const category of categories) {
  const items = library.filter((game) => game.category === category).slice(0, 4)
  picks.push(...items.map((game) => ({ ...game, category })))
}

db.transaction(() => {
  picks.forEach((game, index) => {
    insertGame.run(
      game.name,
      game.category,
      '展示資料',
      game.image,
      `《${game.name}》${game.category}類展示遊戲，等待供應商串接後即可啟動。`,
      index,
    )
  })
})()

const bannerCount = db.prepare('SELECT COUNT(*) AS count FROM banners').get().count
if (bannerCount === 0) {
  db.prepare('INSERT INTO banners (title, subtitle) VALUES (?, ?)').run(
    '新會員註冊享專屬體驗點數',
    '活動內容與優惠辦法依平台正式公告為準。',
  )
}

console.info(`已寫入 ${picks.length} 款展示遊戲（全數為未串接供應商的展示資料）。`)
console.info('可至後台「遊戲目錄」替換名稱、補上啟動網址或調整上架狀態。')
