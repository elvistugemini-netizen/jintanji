import { db } from './database.js'

// 全站設定讀寫。`settings` 表是唯一生效來源，環境變數只在資料庫首次建立時當初始值。
// 費率等營運參數由後台「系統設定」維護，改完不需要重啟服務。

const readSetting = db.prepare('SELECT value FROM settings WHERE key = ?')
const upsertSetting = db.prepare(`
  INSERT INTO settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
  ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
`)

export const getSetting = (key, fallback = '') => {
  const row = readSetting.get(key)
  return row?.value ?? fallback
}

// 整數設定：格式不對或超出範圍時退回 fallback，避免後台存進壞值讓換算爆掉。
export const getSettingInt = (key, fallback, { min = 1, max = 1_000_000 } = {}) => {
  const value = Number(getSetting(key, ''))
  return Number.isSafeInteger(value) && value >= min && value <= max ? value : fallback
}

export const setSettings = (entries) => {
  const pairs = Object.entries(entries)
  if (!pairs.length) return
  db.transaction(() => {
    for (const [key, value] of pairs) upsertSetting.run(key, String(value))
  })()
}
