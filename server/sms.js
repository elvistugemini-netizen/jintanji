// 簡訊發送 adapter：登入驗證碼走這裡，換簡訊商只要改 SMS_PROVIDER 與金鑰。
//
// SMS_PROVIDER=mock（預設，只寫 log，不呼叫外部服務，未申請簡訊商前可先開發）
// SMS_PROVIDER=mitake（三竹 SmSend）
// SMS_PROVIDER=every8d（互動資通）
// 其他值需搭配 SMS_API_URL（以 every8d 的 form 格式送出）
//
// 金鑰：SMS_ACCOUNT / SMS_PASSWORD（三竹為 username/password、Every8D 為 UID/PWD）
// 選用：SMS_SENDER（簡訊來源，Every8D 的 SB）、SMS_API_URL（覆寫預設端點）
import iconv from 'iconv-lite'

const provider = (process.env.SMS_PROVIDER || 'mock').trim().toLowerCase()
const account = process.env.SMS_ACCOUNT?.trim() || ''
const password = process.env.SMS_PASSWORD?.trim() || ''
const sender = process.env.SMS_SENDER?.trim() || ''
const endpoint = process.env.SMS_API_URL?.trim() || ''
const defaultEndpoints = {
  mitake: 'https://smsapi.mitake.com.tw/api/mtk/SmSend',
  every8d: 'https://api.every8d.com/API21/HTTP/sendSMS.ashx',
}

// 三竹 SmSend 預設以 Big5 解讀 smbody，直接送 UTF-8 會變亂碼，
// 因此自行以 Big5 編碼後再 percent-encode（傳統中文都在 Big5 內）。
const toBig5Query = (text) => iconv.encode(String(text), 'big5')
  .toString('hex')
  .match(/.{2}/g)
  .map((hex) => `%${hex}`)
  .join('')

export const smsProvider = provider
export const isSmsConfigured = provider !== 'mock' && Boolean(account && password)

// 台灣門號 09xxxxxxxx → 8869xxxxxxxx（三竹要求國際格式、不含 +）
const toInternational = (phone) => String(phone).replace(/^0/, '886')

async function requestWithTimeout(url, options = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 10_000)
  try {
    return await fetch(url, { ...options, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

export async function sendSms({ phone, message }) {
  if (!isSmsConfigured) {
    console.info(`[SMS:mock] -> ${phone}：${message}`)
    return { ok: true, id: `mock-${Date.now()}` }
  }

  const url = endpoint || defaultEndpoints[provider]
  if (!url) throw new Error(`Unsupported SMS provider: ${provider}`)

  if (provider === 'mitake') {
    // 參數順序依照三竹範例；smbody 以 Big5 送出，不帶 encoding 參數（預設即 Big5）。
    const query = [
      `username=${encodeURIComponent(account)}`,
      `password=${encodeURIComponent(password)}`,
      `dstaddr=${encodeURIComponent(toInternational(phone))}`,
      `smbody=${toBig5Query(message)}`,
      'response=',
    ].join('&')
    const response = await requestWithTimeout(`${url}?${query}`)
    const body = await response.text()
    if (!response.ok) throw new Error(`Mitake HTTP ${response.status}: ${body.slice(0, 120)}`)
    const messageId = body.match(/msgid=([^\s&]+)/i)?.[1]
    if (!messageId) throw new Error(`Mitake 發送失敗：${body.slice(0, 160)}`)
    console.info(`[SMS:mitake] ${phone} msgid=${messageId}`)
    return { ok: true, id: messageId }
  }

  // Every8D 與其他 form-based 簡訊商（UID / PWD / MSG / DEST）
  const form = new URLSearchParams({
    UID: account,
    PWD: password,
    MSG: message,
    DEST: phone,
    RETURNSTATUS: '1',
  })
  if (sender) form.set('SB', sender)
  const response = await requestWithTimeout(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form,
  })
  const body = await response.text()
  if (!response.ok) throw new Error(`${provider} HTTP ${response.status}: ${body.slice(0, 120)}`)
  // 回應格式：狀態碼,說明,訊息編號(,重複編號)
  const [status, description, messageId] = body.split(',')
  if (!(Number(status) >= 1)) throw new Error(`${provider} 發送失敗：${description || body.slice(0, 160)}`)
  return { ok: true, id: (messageId || '').trim() }
}
