import { createCipheriv, createHash, timingSafeEqual } from 'node:crypto'
import { getSettingInt } from './settings.js'

// GASH POINT GPS（Global Payment System）線上金流介接。
// 規格來源：GPS 線上金流系統介接整合說明書 V22.00（2026/07/14）
//   - 交易介面 order.aspx（MSG_TYPE 0100，PCODE 300000 訂單）
//   - 請款服務 settle.asmx（MSG_TYPE 0500，交易成功後必須請款）
//   - 訂單查詢 checkorder.asmx（MSG_TYPE 0100，PCODE 200000）
// 雙方往來電文一律為 BASE64(XML)，並以 3DES-CBC + SHA1 產生 ERQC／ERPC 互相驗證：
//   ERQC = BASE64(SHA1(BASE64(3DES_CBC(CID + COID + CUID + AMOUNT(14) + PASSWORD))))
//   ERPC = BASE64(SHA1(BASE64(3DES_CBC(CID + COID + RRN  + CUID + AMOUNT(14) + RCODE))))

const trimTrailingSlash = (value) => String(value || '').replace(/\/+$/, '')

const environment = String(process.env.GASH_ENV || 'stage').toLowerCase() === 'production'
  ? 'production'
  : 'stage'

// 測試／正式環境端點（說明書 1.4、3.1、4.1、5.1），可用環境變數逐項覆寫。
const endpoints = {
  stage: {
    order: 'https://stage-api.eg.gashplus.com/CP_Module/order.aspx',
    settle: 'https://stage-api.eg.gashplus.com/CP_Module/settle.asmx',
    checkOrder: 'https://stage-api.eg.gashplus.com/CP_Module/checkorder.asmx',
  },
  production: {
    order: 'https://api.eg.gashplus.com/CP_Module/order.aspx',
    settle: 'https://api.eg.gashplus.com/CP_Module/settle.asmx',
    checkOrder: 'https://api.eg.gashplus.com/CP_Module/checkorder.asmx',
  },
}

const asInteger = (value, fallback) => {
  const number = Number(value)
  return Number.isSafeInteger(number) && number > 0 ? number : fallback
}

export const gashConfig = {
  environment,
  orderUrl: String(process.env.GASH_ORDER_URL || endpoints[environment].order).trim(),
  settleUrl: String(process.env.GASH_SETTLE_URL || endpoints[environment].settle).trim(),
  checkOrderUrl: String(process.env.GASH_CHECK_ORDER_URL || endpoints[environment].checkOrder).trim(),
  // 商家參數（由樂點核發）：MID 商家代號、CID 商家服務代碼、PASSWORD 交易密碼 $p、KEY 密鑰1 $k、IV 密鑰2 $v。
  mid: String(process.env.GASH_MID || '').trim(),
  cid: String(process.env.GASH_CID || '').trim(),
  password: String(process.env.GASH_PASSWORD || ''),
  // 交易密鑰 1／2 由樂點以 BASE64 形式提供，使用前需先解碼（說明書附件四注意事項）。
  keyBase64: String(process.env.GASH_KEY || '').trim(),
  ivBase64: String(process.env.GASH_IV || '').trim(),
  currency: String(process.env.GASH_CUID || 'TWD').trim().toUpperCase(),
  // ORDER_TYPE 固定 E：不指定付款代收業者（介接注意事項 3）。
  orderType: 'E',
  // 實際通路代碼，主要用於請款（PAID 需與原交易一致）。
  defaultPaid: String(process.env.GASH_DEFAULT_PAID || 'COPGAM05').trim(),
  // 實際費率存在 settings.pointsPerTwd（後台「系統設定 → 點數匯率」維護），這裡只是預設值。
  pointsPerTwd: 100,
  returnUrl: String(process.env.GASH_RETURN_URL || '').trim(),
  notifyUrl: String(process.env.GASH_NOTIFY_URL || '').trim(),
  returnRedirect: trimTrailingSlash(process.env.GASH_RETURN_REDIRECT || ''),
  // 10 分鐘批次對帳（介接注意事項 8、2.3 流程說明）。
  reconcileIntervalMs: asInteger(process.env.GASH_RECONCILE_INTERVAL_MS, 10 * 60 * 1000),
  // 未確認訂單的查詢範圍：3 分鐘以前、2 小時以內。
  reconcileMinimumAgeMs: 3 * 60 * 1000,
  reconcileWindowMs: 2 * 60 * 60 * 1000,
}

// 每次呼叫都讀資料庫，後台調整匯率後下一個請求立即生效（不必重啟）。
export const getPointsPerTwd = () => getSettingInt('pointsPerTwd', gashConfig.pointsPerTwd)

export const isGashConfigured = () => Boolean(
  gashConfig.cid
  && gashConfig.password
  && gashConfig.keyBase64
  && gashConfig.ivBase64
  && getPointsPerTwd() > 0,
)

export class GashError extends Error {
  constructor(code, { message, rcode, retryable, status } = {}) {
    super(message || code)
    this.name = 'GashError'
    this.code = code
    this.rcode = rcode || ''
    this.retryable = retryable === true
    this.status = status || null
  }
}

const amountPattern = /^\d+(?:\.\d{1,2})?$/

// AMOUNT 在壓碼時固定為 12 碼整數 + 2 碼小數（共 14 碼，不含小數點）。
export const toAmount14 = (value) => {
  const text = String(value ?? '').trim()
  if (!amountPattern.test(text)) return null
  const cents = Math.round(Number(text) * 100)
  if (!Number.isSafeInteger(cents) || cents <= 0) return null
  return String(cents).padStart(14, '0')
}

// 站內點數換算：費率由後台「系統設定 → 點數匯率」維護，最後無條件捨去避免多給點。
export const amountToGashPoints = (amount) => {
  const points = Number(amount) * getPointsPerTwd()
  return Number.isFinite(points) && points > 0 ? Math.floor(points) : 0
}

const escapeXml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&apos;')

const unescapeXml = (value) => String(value ?? '')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"')
  .replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_match, code) => String.fromCharCode(Number(code)))
  .replace(/&amp;/g, '&')

// 3DES-CBC(SHA1) 壓碼：ERQC 與 ERPC 只差在組合字串內容。
const mac = (plain) => {
  if (!gashConfig.keyBase64 || !gashConfig.ivBase64) throw new GashError('GASH_NOT_CONFIGURED')
  const key = Buffer.from(gashConfig.keyBase64, 'base64')
  const iv = Buffer.from(gashConfig.ivBase64, 'base64')
  if (key.length !== 24) throw new GashError('GASH_KEY_INVALID', { message: 'GASH_KEY 解碼後必須是 24 bytes。' })
  if (iv.length !== 8) throw new GashError('GASH_IV_INVALID', { message: 'GASH_IV 解碼後必須是 8 bytes。' })
  const cipher = createCipheriv('des-ede3-cbc', key, iv)
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]).toString('base64')
  return createHash('sha1').update(encrypted, 'utf8').digest('base64')
}

export const buildErqc = ({ cid, coid, cuid, amount }) => {
  const amount14 = toAmount14(amount)
  if (!amount14) throw new GashError('GASH_AMOUNT_INVALID', { message: '交易金額格式不正確。' })
  return mac(`${cid}${coid}${cuid}${amount14}${gashConfig.password}`)
}

export const buildErpc = ({ cid, coid, rrn, cuid, amount, rcode }) => {
  const amount14 = toAmount14(amount)
  if (!amount14) throw new GashError('GASH_AMOUNT_INVALID', { message: '交易金額格式不正確。' })
  return mac(`${cid}${coid}${rrn}${cuid}${amount14}${rcode}`)
}

const toNodes = (fields) => Object.entries(fields)
  .filter(([, value]) => value !== undefined && value !== null && String(value) !== '')
  .map(([tag, value]) => `<${tag}>${escapeXml(value)}</${tag}>`)
  .join('')

const toBase64 = (xml) => Buffer.from(xml, 'utf8').toString('base64')

export const encodeXml = (xml) => toBase64(xml)

// 交易請求（說明書 3.2.1）。ORDER_TYPE 固定 E，USER_ACCTID 為風控必要參數且須唯一。
export const buildOrderRequest = ({ coid, amount, userAcctId, productName, memo, extension, returnUrl }) => {
  const erqc = buildErqc({ cid: gashConfig.cid, coid, cuid: gashConfig.currency, amount })
  const xml = `<?xml version="1.0" encoding="UTF-8"?><TRANS>${toNodes({
    MSG_TYPE: '0100',
    PCODE: '300000',
    CID: gashConfig.cid,
    COID: coid,
    CUID: gashConfig.currency,
    AMOUNT: amount,
    ERQC: erqc,
    RETURN_URL: returnUrl || gashConfig.returnUrl,
    ORDER_TYPE: gashConfig.orderType,
    MID: gashConfig.mid,
    USER_ACCTID: userAcctId,
    PRODUCT_NAME: productName,
    MEMO: memo,
    EXTENSION: extension,
  })}</TRANS>`
  return { xml, data: toBase64(xml), erqc }
}

const normalizeBase64 = (value) => {
  // 主動通知若未經 URL encode，BASE64 的「+」會被解析成空白（說明書 3.3.1 注意事項）。
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  if (!text) return ''
  const compact = text.replace(/ /g, '+')
  return compact
}

export const decodeTrans = (data) => {
  const base64 = normalizeBase64(data)
  if (!base64) return null
  let xml
  try {
    xml = Buffer.from(base64, 'base64').toString('utf8')
  } catch {
    return null
  }
  if (!xml.includes('<TRANS')) return null
  const trans = {}
  // 先移除最外層 <TRANS>…</TRANS>，否則非貪婪比對會把整個區塊當成一個節點。
  const inner = xml.replace(/<\/?TRANS\s*\/?>/g, '')
  for (const match of inner.matchAll(/<([A-Za-z0-9_]+)>([\s\S]*?)<\/\1>/g)) {
    trans[match[1]] = unescapeXml(match[2]).trim()
  }
  return Object.keys(trans).length ? { trans, xml } : null
}

// ERPC 驗證：失敗單（PAY_STATUS=F／T／C）壓碼可能不成立，呼叫端需自行決定是否放行。
export const verifyErpc = ({ trans }) => {
  if (!trans?.CID || !trans?.COID || !trans?.RRN || !trans?.CUID || !trans?.AMOUNT || !trans?.ERPC) return false
  let expected
  try {
    expected = buildErpc({
      cid: trans.CID,
      coid: trans.COID,
      rrn: trans.RRN,
      cuid: trans.CUID,
      amount: trans.AMOUNT,
      rcode: trans.RCODE || '',
    })
  } catch {
    return false
  }
  const provided = Buffer.from(String(trans.ERPC))
  const wanted = Buffer.from(expected)
  return provided.length === wanted.length && timingSafeEqual(provided, wanted)
}

const soapEnvelope = (data) => `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <getResponse xmlns="http://egsys.org/"><data>${data}</data></getResponse>
  </soap:Body>
</soap:Envelope>`

const soapResultPattern = /<(?:\w+:)?getResponseResult[^>]*>([\s\S]*?)<\/(?:\w+:)?getResponseResult>/

// 請款與查單都走同一支 Web Service 方法（getResponse），差別只在 PCODE 與網址。
const soapRequest = async (url, data, { timeoutMs = 20_000 } = {}) => {
  let response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml; charset=utf-8',
        SOAPAction: '"http://egsys.org/getResponse"',
      },
      body: soapEnvelope(data),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (error) {
    throw new GashError('GASH_NETWORK_ERROR', {
      message: error?.message || 'GPS 連線失敗。',
      retryable: true,
    })
  }

  const text = await response.text()
  if (!response.ok) {
    throw new GashError('GASH_HTTP_ERROR', {
      status: response.status,
      message: text.slice(0, 200),
      retryable: response.status >= 500,
    })
  }
  const match = soapResultPattern.exec(text)
  if (!match) throw new GashError('GASH_UNPARSEABLE_RESPONSE', { message: text.slice(0, 200), retryable: true })
  const decoded = decodeTrans(unescapeXml(match[1]))
  if (!decoded) throw new GashError('GASH_UNPARSEABLE_RESPONSE', { message: match[1].slice(0, 200), retryable: true })
  return decoded
}

// 訂單查詢（說明書 5.5）：
export const queryGashOrder = ({ coid, amount }) => {
  const erqc = buildErqc({ cid: gashConfig.cid, coid, cuid: gashConfig.currency, amount })
  const xml = `<?xml version="1.0" encoding="UTF-8"?><TRANS>${toNodes({
    MSG_TYPE: '0100',
    PCODE: '200000',
    CID: gashConfig.cid,
    COID: coid,
    CUID: gashConfig.currency,
    AMOUNT: amount,
    ERQC: erqc,
  })}</TRANS>`
  return soapRequest(gashConfig.checkOrderUrl, toBase64(xml))
}

// 請款（說明書 4.5）：交易成功（PAY_STATUS=S、RCODE=0000）後必須呼叫，PAID 需與原交易相同。
export const settleGashOrder = ({ coid, amount, paid }) => {
  const erqc = buildErqc({ cid: gashConfig.cid, coid, cuid: gashConfig.currency, amount })
  const xml = `<?xml version="1.0" encoding="UTF-8"?><TRANS>${toNodes({
    MSG_TYPE: '0500',
    PCODE: '300000',
    CID: gashConfig.cid,
    COID: coid,
    CUID: gashConfig.currency,
    PAID: paid || gashConfig.defaultPaid,
    AMOUNT: amount,
    ERQC: erqc,
    MID: gashConfig.mid,
  })}</TRANS>`
  return soapRequest(gashConfig.settleUrl, toBase64(xml))
}

// 需重新查單的 PAY_STATUS／RCODE（說明書 2.3、5.4）。
export const pendingPayStatuses = ['0', 'W']
export const retryRcodes = ['9004', '9998', '9999', '2001']
export const isGashPendingTrans = (trans) => (
  pendingPayStatuses.includes(String(trans?.PAY_STATUS || ''))
  || retryRcodes.includes(String(trans?.RCODE || ''))
)
export const isGashSettledRcode = (rcode) => String(rcode || '') === '0000'

// 樂點核發的付款通路代碼對照（正式環境 2026-11-26 提供），用於後台顯示與請款對帳核對。
// 交易以 ORDER_TYPE=E 不指定通路，實際 PAID 由 GPS 回傳。
export const gashPaidLabels = {
  BNKB0702: '國際信用卡（永豐信用卡）',
  BNK80801: '玉山銀行 WEB ATM',
  BNK80806: '玉山（時）16 碼虛擬帳號',
  BNK82204: '銀聯卡（中信）',
  BNK82246: 'Apple Pay（中信）',
  BNK82213: 'Google Pay 台灣 Tap Pay（中信）',
  COP7EP01: '7-11 即時儲',
  COPFMP01: '全家立即儲',
  COPGAM05: 'PINHALL_Mobile（GASH 點數）',
  COPGAM09: '錢包扣點（帳號綁定）',
  COPHLP01: '萊爾富即時儲',
  COPLPC01: 'LINE Pay',
  COPOKP01: 'OK 即時儲',
  GPBNK13: '橘子支行動支付（全通路）',
  TELCHT21: '中華電信 QR 碼支付',
  TELFET01: '遠傳電信一般型',
  TELTCC01: '台灣大哥大一般型',
}

// 預設啟用 GASH 風控的通路：超商即時儲與錢包扣點，交易必須帶唯一 USER_ACCTID，
// 且可能被導向風控 OTP 頁（介接注意事項）。
export const gashRiskControlPaids = new Set(['COP7EP01', 'COPFMP01', 'COPHLP01', 'COPOKP01', 'COPGAM09'])

export const gashPaidLabel = (paid) => {
  const code = String(paid || '').toUpperCase()
  if (!code) return ''
  return gashPaidLabels[code] || code
}
