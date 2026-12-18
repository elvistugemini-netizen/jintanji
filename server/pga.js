import { createHmac } from 'node:crypto'
import { getSettingInt } from './settings.js'

const trimBaseUrl = (value) => String(value || '').replace(/\/+$/, '')

export const pgaConfig = {
  baseUrl: trimBaseUrl(process.env.PGA_BASE_URL),
  apiKey: String(process.env.PGA_API_KEY || ''),
  apiSecret: String(process.env.PGA_API_SECRET || ''),
  siteId: String(process.env.PGA_SITE_ID || ''),
  // 供應商端幣別代碼為 NTD（不是 TWD）；未列 NTD 的廠商將無法開局。
  currency: String(process.env.PGA_CURRENCY || 'NTD').trim().toUpperCase(),
  walletMode: String(process.env.PGA_WALLET_MODE || 'SEAMLESS').toUpperCase(),
}

// 費率預設值（資料庫值異常時使用）；實際費率存在 settings.pointsPerCurrency，由後台維護。
export const DEFAULT_POINTS_PER_CURRENCY = 100

// 廠商計價單位與站台幣別的倍率。bole 在 PGA 端是 TWD2（1 TWD = 1000 單位），
// 而 PGA 的錢包回調只帶站台幣別 NTD 與 gameCode，因此這裡依 gameCode 前綴換算。
const pgaAmountScales = { bole: 1000 }
export const pgaAmountScale = (gameCode) => {
  const provider = String(gameCode || '').split(/[_-]/)[0].toLowerCase()
  return pgaAmountScales[provider] || 1
}

// 每次呼叫都讀資料庫，後台調整匯率後下一個請求立即生效（不必重啟）。
export const getPointsPerCurrency = () => getSettingInt('pointsPerCurrency', DEFAULT_POINTS_PER_CURRENCY)

export const isPgaConfigured = () => Boolean(
  pgaConfig.baseUrl && pgaConfig.apiKey && pgaConfig.apiSecret
  && getPointsPerCurrency() > 0,
)

// 目錄只保留支援站台幣別的廠商／遊戲，避免上架了卻在開局時回 CURRENCY_NOT_SUPPORTED。
// 供應商未回傳 currencies 時視為支援，避免整份目錄被清空。
export const supportsCurrency = (item) => {
  const currencies = Array.isArray(item?.currencies) ? item.currencies : []
  return currencies.length === 0 || currencies.includes(pgaConfig.currency)
}

export class PgaApiError extends Error {
  constructor(code, { message, traceId, status, retryable } = {}) {
    super(message || code)
    this.name = 'PgaApiError'
    this.code = code
    this.traceId = traceId || null
    this.status = status || null
    this.retryable = retryable === true
  }
}

const withoutEmpty = (value) => Object.fromEntries(
  Object.entries(value).filter(([, item]) => item !== undefined && item !== null && item !== ''),
)

const sign = (timestamp, rawBody) => createHmac('sha256', pgaConfig.apiSecret)
  .update(`${timestamp}.`)
  .update(rawBody)
  .digest('hex')

export async function pgaPost(path, body = {}, { timeoutMs = 10_000 } = {}) {
  if (!isPgaConfigured()) throw new PgaApiError('PGA_NOT_CONFIGURED')
  const rawBody = JSON.stringify(withoutEmpty({ siteId: pgaConfig.siteId, ...body }))
  const timestamp = String(Date.now())
  let response
  try {
    response = await fetch(`${pgaConfig.baseUrl}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Agg-Key': pgaConfig.apiKey,
        'X-Agg-Timestamp': timestamp,
        'X-Agg-Signature': sign(timestamp, rawBody),
      },
      body: rawBody,
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (error) {
    throw new PgaApiError('NETWORK_ERROR', {
      message: error?.message || 'PGA 連線失敗。',
      retryable: true,
    })
  }

  const text = await response.text()
  try {
    return JSON.parse(text)
  } catch {
    throw new PgaApiError('UNPARSEABLE_RESPONSE', {
      status: response.status,
      message: text.slice(0, 200),
      retryable: true,
    })
  }
}

export const toPlayerId = (userId) => `ktj${userId}`

export const pointsToAmount = (points) => (points / getPointsPerCurrency()).toFixed(2)

export const amountToPoints = (amount) => Math.round(Number(amount) * getPointsPerCurrency())

const amountPattern = /^\d+(?:\.\d{1,10})?$/

export const parseAmount = (value) => {
  if (typeof value !== 'string' || !amountPattern.test(value)) return null
  return Number(value) > 0 ? value : null
}

export const pga = {
  launch: (payload) => pgaPost('/launch', payload),
  providers: () => pgaPost('/providers'),
  games: (params = {}) => pgaPost('/games', params),
  registerPlayer: (playerId) => pgaPost('/players/register', {
    playerId,
    currency: pgaConfig.currency,
  }),
  deposit: ({ orderId, playerId, amount }) => pgaPost('/wallet/deposit', {
    orderId,
    playerId,
    currency: pgaConfig.currency,
    amount,
  }),
  withdraw: ({ orderId, playerId, amount, all }) => pgaPost('/wallet/withdraw', {
    orderId,
    playerId,
    currency: pgaConfig.currency,
    ...(all ? { all: true } : { amount }),
  }, { timeoutMs: 20_000 }),
  balance: (playerId) => pgaPost('/wallet/balance', {
    playerId,
    currency: pgaConfig.currency,
  }),
  order: (orderId) => pgaPost('/wallet/order', { orderId }),
  kick: (playerId) => pgaPost('/players/kick', { playerId }),
}
