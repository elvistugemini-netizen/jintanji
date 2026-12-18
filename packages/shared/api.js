// 三平台共用的 API 客戶端。開發時走 Vite proxy，正式環境可設定 VITE_API_URL。
const baseUrl = String(import.meta.env?.VITE_API_URL || '').replace(/\/+$/, '')

export async function api(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers },
    credentials: 'include',
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    const error = new Error(payload.error || '操作失敗，請稍後再試。')
    error.status = response.status
    throw error
  }
  return payload
}

export const formatPoints = (value) => Number(value || 0).toLocaleString('zh-TW')

// SQLite 的 CURRENT_TIMESTAMP 是 UTC 且不帶時區，需補上 Z 才能正確轉成本地時間。
function toDate(value) {
  if (!value) return null
  const normalized = String(value).includes('T') ? String(value) : `${value.replace(' ', 'T')}Z`
  const date = new Date(normalized)
  return Number.isNaN(date.getTime()) ? null : date
}

export function formatDateTime(value) {
  const date = toDate(value)
  return date ? date.toLocaleString('zh-TW', { hour12: false }) : '—'
}

export function formatDate(value) {
  const date = toDate(value)
  return date ? date.toLocaleDateString('zh-TW') : '—'
}

export const brand = {
  name: '金探吉',
  tagline: '刺激快感一觸即發',
  lineId: '@888jtj',
  lineUrl: 'https://line.me/R/ti/p/@888jtj',
}

export const officialUrl = import.meta.env?.VITE_OFFICIAL_URL || 'http://localhost:4173'
export const adminUrl = import.meta.env?.VITE_ADMIN_URL || 'http://localhost:5175'
export const playerUrl = import.meta.env?.VITE_PLAYER_URL || 'http://localhost:5174'
