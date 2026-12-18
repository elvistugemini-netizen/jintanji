import 'dotenv/config'
import express from 'express'
import { rateLimit } from 'express-rate-limit'
import { randomBytes, randomInt, createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { db, createUser, findOrCreateLineUser, hashPassword, verifyPassword } from './database.js'
import { sendSms, smsProvider, isSmsConfigured } from './sms.js'
import {
  pga,
  pgaConfig,
  isPgaConfigured,
  supportsCurrency,
  PgaApiError,
  pointsToAmount,
  amountToPoints,
  getPointsPerCurrency,
  pgaAmountScale,
  parseAmount,
  toPlayerId,
} from './pga.js'
import {
  gashConfig,
  isGashConfigured,
  GashError,
  buildOrderRequest,
  decodeTrans,
  verifyErpc,
  queryGashOrder,
  settleGashOrder,
  amountToGashPoints,
  getPointsPerTwd,
  gashPaidLabel,
} from './gash.js'
import { setSettings } from './settings.js'

const isProduction = process.env.NODE_ENV === 'production'
const cookieName = 'kingtanji_session'
const sessionLifetimeMs = 14 * 24 * 60 * 60 * 1000
const categories = ['公道伯', '捕魚', '電子', '棋牌', '街機', '新品']

// LINE Login Channel（LINE Developers）。Channel secret 只留在伺服器端，
// 前端一律導向 /api/auth/line，由後端發起授權並交換 token。
const lineChannelId = process.env.LINE_CHANNEL_ID?.trim() || ''
const lineChannelSecret = process.env.LINE_CHANNEL_SECRET?.trim() || ''
const lineCallbackUrl = process.env.LINE_CALLBACK_URL?.trim() || ''
const lineConfigured = Boolean(lineChannelId && lineChannelSecret)
const lineStateCookie = 'ktj_line_state'
const lineStateLifetimeMs = 10 * 60 * 1000

// 簡訊驗證碼登入：6 位數、5 分鐘有效、同一門號 60 秒內不可重發、每小時最多 5 封。
const smsCodeTtlMs = 5 * 60 * 1000
const smsResendCooldownMs = 60 * 1000
const smsHourlyLimit = 5
const smsMaxAttempts = 5
// 未設定簡訊商時，開發/測試環境直接回傳驗證碼；正式環境需 SMS_DEV_ECHO=1 才會回傳。
const smsDevEcho = process.env.SMS_DEV_ECHO === '1' || (!isProduction && !isSmsConfigured)

// 三個平台各自在不同網域／埠號，Cookie 與 CORS 需可跨來源共用登入狀態。
const cookieDomain = process.env.COOKIE_DOMAIN?.trim() || undefined
const cookieSameSite = process.env.COOKIE_SAMESITE?.trim() || 'lax'
const allowedOrigins = String(
  process.env.CORS_ORIGINS
  || 'http://localhost:4173,http://localhost:5174,http://localhost:5175',
).split(',').map((origin) => origin.trim()).filter(Boolean)

const app = express()

app.disable('x-powered-by')
app.set('trust proxy', 1)
app.use(express.json({
  limit: '32kb',
  verify: (req, _res, buf) => { req.rawBody = buf },
}))
app.use(express.urlencoded({ extended: false, limit: '32kb' }))
app.use(express.text({ type: ['text/*'], limit: '32kb' }))
app.use((req, res, next) => {
  const origin = req.headers.origin
  if (origin && (allowedOrigins.includes('*') || allowedOrigins.includes(origin))) {
    res.set('Access-Control-Allow-Origin', origin)
    res.set('Vary', 'Origin')
    res.set('Access-Control-Allow-Credentials', 'true')
    res.set('Access-Control-Allow-Headers', 'Content-Type')
    res.set('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS')
  }
  res.set('X-Content-Type-Options', 'nosniff')
  res.set('X-Frame-Options', 'DENY')
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  if (req.method === 'OPTIONS') return res.sendStatus(204)
  return next()
})

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: '登入嘗試過多，請 15 分鐘後再試。' },
})
const registrationLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: '註冊次數過多，請稍後再試。' },
})
const lineLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'LINE 登入嘗試過多，請 15 分鐘後再試。' },
})
const smsRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: '驗證碼申請次數過多，請稍後再試。' },
})
const smsVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: '驗證次數過多，請稍後再試。' },
})

const toPublicUser = (user) => ({
  id: user.id,
  email: user.email,
  displayName: user.display_name,
  role: user.role,
  referralCode: user.referral_code,
  points: user.points,
  // VIP 等級由後台設定（含綁定手機自動升級），前台只讀取顯示。
  vipLevel: Number(user.vip_level) || 1,
  vipLabel: vipLevelLabel(user.vip_level),
  isActive: user.is_active !== 0,
  // 帳號狀態：active（正常）／suspended（停權）／closed（關閉帳號）。
  accountStatus: user.account_status || 'active',
  // 聊天禁言到期時間（UTC；空字串代表未禁言）。
  chatMutedUntil: user.chat_muted_until || '',
  // LINE 登入建立的帳號沒有使用者知道的密碼，前台改顯示「以 LINE 登入」。  lineLinked: Boolean(user.line_user_id),
  avatarUrl: user.line_picture_url || '',
  // 簡訊登入需先由後台綁定手機，前端只拿到遮罩後的號碼。
  phoneBound: Boolean(user.phone),
  phoneMasked: maskPhone(user.phone),
  createdAt: user.created_at,
})

// 只接受台灣手機：0912345678、+886912345678、886912345678 都正規化為 09xxxxxxxx。
function normalizePhone(value) {
  const digits = String(value ?? '').replace(/\D/g, '')
  if (/^09\d{8}$/.test(digits)) return digits
  if (/^8869\d{8}$/.test(digits)) return `0${digits.slice(3)}`
  return ''
}

const maskPhone = (phone) => (
  phone ? `${String(phone).slice(0, 4)}***${String(phone).slice(-3)}` : ''
)

const cookieValue = (req, name) => {
  const prefix = `${name}=`
  const value = req.headers.cookie?.split(';').map((part) => part.trim()).find((part) => part.startsWith(prefix))
  return value ? decodeURIComponent(value.slice(prefix.length)) : null
}

const tokenDigest = (token) => createHash('sha256').update(token).digest('hex')
const parseId = (value) => {
  const id = Number(value)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}
const cookieOptions = {
  httpOnly: true,
  secure: isProduction,
  sameSite: cookieSameSite,
  domain: cookieDomain,
  path: '/',
}
const setSessionCookie = (res, token) => res.cookie(cookieName, token, { ...cookieOptions, maxAge: sessionLifetimeMs })
const clearSessionCookie = (res) => res.clearCookie(cookieName, cookieOptions)

const text = (value, max) => String(value ?? '').trim().slice(0, max)
const isEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)

// VIP 等級顯示名稱：1~5 級為 VIPn，6 級（含）以上為 VVIP。
function vipLevelLabel(level) {
  const value = Number(level)
  if (!Number.isSafeInteger(value) || value < 1) return 'VIP1'
  return value >= 6 ? 'VVIP' : `VIP${value}`
}

const clampInt = (value, min, max, fallback) => {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(number)))
}

function currentUser(req) {
  const token = cookieValue(req, cookieName)
  if (!token) return null
  return db.prepare(`
    SELECT users.* FROM sessions
    JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ? AND julianday(sessions.expires_at) > julianday('now')
  `).get(tokenDigest(token))
}

// 帳號受限時回傳給會員看的訊息；正常帳號回空字串。
function accountBlockedMessage(user) {
  if (!user) return ''
  if ((user.account_status || 'active') === 'closed') return '此帳號已關閉，請聯繫客服。'
  if (user.is_active === 0 || (user.account_status || 'active') !== 'active') return '此帳號已停權，請聯繫客服。'
  return ''
}

function requireUser(req, res, next) {
  const user = currentUser(req)
  if (!user) return res.status(401).json({ error: '請先登入。' })
  const blocked = accountBlockedMessage(user)
  if (blocked) return res.status(403).json({ error: blocked })
  req.user = user
  return next()
}

function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: '此操作需要管理員權限。' })
  return next()
}

function createSession(userId, res) {
  const token = randomBytes(32).toString('base64url')
  const expiresAt = new Date(Date.now() + sessionLifetimeMs).toISOString()
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(
    tokenDigest(token),
    userId,
    expiresAt,
  )
  setSessionCookie(res, token)
}

function addPoints(userId, amount, type, description) {
  return db.transaction(() => {
    const user = db.prepare('SELECT points FROM users WHERE id = ?').get(userId)
    if (!user) throw new Error('找不到會員。')
    const nextBalance = user.points + amount
    if (nextBalance < 0) throw new Error('點數不足，無法扣除。')
    db.prepare('UPDATE users SET points = ? WHERE id = ?').run(nextBalance, userId)
    db.prepare(`
      INSERT INTO wallet_ledger (user_id, entry_type, amount, balance_after, description)
      VALUES (?, ?, ?, ?, ?)
    `).run(userId, type, amount, nextBalance, description)
    return nextBalance
  })()
}

function writeAudit(actor, action, targetType = '', targetId = '', detail = '') {
  db.prepare(`
    INSERT INTO admin_audit_logs (actor_id, actor_email, action, target_type, target_id, detail)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(actor?.id ?? null, actor?.email ?? '', action, targetType, String(targetId ?? ''), detail)
}

function settingsMap() {
  const rows = db.prepare('SELECT key, value FROM settings').all()
  return Object.fromEntries(rows.map((row) => [row.key, row.value]))
}

// 手機綁定獎勵設定（後台「系統設定」維護）：是否自動派點、點數數量、升到哪個 VIP 等級。
function phoneBindRewardConfig(settings = settingsMap()) {
  return {
    bonusEnabled: settings.phoneBindBonusEnabled !== '0',
    // 設定列遺失時沿用資料庫預設值（10000 點 / VIP2）。
    bonusPoints: clampInt(settings.phoneBindBonusPoints, 0, 1_000_000, 10000),
    // 0 代表綁定不升級，維持會員目前等級。
    vipLevel: clampInt(settings.phoneBindVipLevel, 0, 6, 2),
  }
}

// 綁定手機後自動派點與升級 VIP。
// - 派點：每個帳號只發一次（phone_bonus_claimed_at），解除再綁不會重複領取。
// - VIP：只升不降，解除綁定不會降級。
// 回傳本次實際發放的點數與等級變化，讓前台可以顯示獎勵提示。
function grantPhoneBindRewards(userId) {
  const config = phoneBindRewardConfig()
  return db.transaction(() => {
    const user = db.prepare('SELECT points, vip_level, phone_bonus_claimed_at FROM users WHERE id = ?').get(userId)
    if (!user) return { pointsAwarded: 0, vipLevel: 1, vipUpgraded: false, bonusGranted: false }

    let pointsAwarded = 0
    if (config.bonusEnabled && config.bonusPoints > 0 && !user.phone_bonus_claimed_at) {
      pointsAwarded = config.bonusPoints
      const balance = user.points + config.bonusPoints
      db.prepare('UPDATE users SET points = ?, phone_bonus_claimed_at = CURRENT_TIMESTAMP WHERE id = ?')
        .run(balance, userId)
      db.prepare(`
        INSERT INTO wallet_ledger (user_id, entry_type, amount, balance_after, description)
        VALUES (?, 'phone_bind_bonus', ?, ?, ?)
      `).run(userId, config.bonusPoints, balance, `手機綁定獎勵（+${config.bonusPoints} 點）`)
    }

    const currentVip = clampInt(user.vip_level, 1, 6, 1)
    const nextVip = config.vipLevel > currentVip ? config.vipLevel : currentVip
    if (nextVip !== currentVip) {
      db.prepare('UPDATE users SET vip_level = ? WHERE id = ?').run(nextVip, userId)
    }

    return {
      pointsAwarded,
      bonusGranted: pointsAwarded > 0,
      vipLevel: nextVip,
      vipLabel: vipLevelLabel(nextVip),
      vipUpgraded: nextVip > currentVip,
    }
  })()
}

// ---- VIP 自動升級制度（條件由後台「VIP 制度」設定，門檻取自 VIP 條件表） ----
// 計算週期為當月（UTC）：累積儲值 = 當月 GASH 已入帳訂單金額（TWD）；
// 累積押注 = 當月遊戲下注（game_bet）扣點合計。
const vipDefaultDepositThresholds = [
  { level: 3, amount: 1000 },
  { level: 4, amount: 5000 },
  { level: 5, amount: 10000 },
  { level: 6, amount: 20000 },
]
const vipDefaultBetThresholds = [
  { level: 3, points: 5000000 },
  { level: 4, points: 20000000 },
  { level: 5, points: 50000000 },
  { level: 6, points: 80000000 },
]

function parseVipThresholds(raw, field, fallback) {
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return fallback
    const list = parsed.map((item) => ({
      level: clampInt(item?.level, 1, 6, 0),
      [field]: Math.max(0, Math.trunc(Number(item?.[field]) || 0)),
    })).filter((item) => item.level >= 1 && item[field] > 0)
    return list.length ? list : fallback
  } catch {
    return fallback
  }
}

function vipRulesConfig(settings = settingsMap()) {
  return {
    enabled: settings.vipAutoUpgradeEnabled !== '0',
    firstDepositLevel: clampInt(settings.vipFirstDepositLevel, 0, 6, 3),
    depositThresholds: parseVipThresholds(settings.vipDepositThresholds, 'amount', vipDefaultDepositThresholds),
    betThresholds: parseVipThresholds(settings.vipBetThresholds, 'points', vipDefaultBetThresholds),
  }
}

// 後台儲存 VIP 門檻時的格式檢查：只接受 level 3～6、非負整數門檻。
function parseThresholdPayload(value, field) {
  if (!Array.isArray(value)) return null
  const list = []
  for (const item of value) {
    const level = Number(item?.level)
    const threshold = Number(item?.[field])
    if (!Number.isSafeInteger(level) || level < 3 || level > 6) return null
    if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1_000_000_000) return null
    list.push({ level, [field]: Math.trunc(threshold) })
  }
  return list
}

const vipMonthKey = () => new Date().toISOString().slice(0, 7)

function monthlyDepositAmount(userId) {
  const row = db.prepare(`
    SELECT COALESCE(SUM(CAST(amount AS REAL)), 0) AS total FROM gash_orders
    WHERE user_id = ? AND status = 'SUCCESS' AND substr(created_at, 1, 7) = ?
  `).get(userId, vipMonthKey())
  return Number(row?.total) || 0
}

function monthlyBetPoints(userId) {
  const row = db.prepare(`
    SELECT COALESCE(SUM(-amount), 0) AS total FROM wallet_ledger
    WHERE user_id = ? AND entry_type = 'game_bet' AND substr(created_at, 1, 7) = ?
  `).get(userId, vipMonthKey())
  return Number(row?.total) || 0
}

const hasSuccessfulDeposit = (userId) => Boolean(db.prepare(
  "SELECT 1 FROM gash_orders WHERE user_id = ? AND status = 'SUCCESS' LIMIT 1",
).get(userId))

// 檢查會員當月累積儲值／累積押注是否達到更高 VIP 門檻；只升不降。
// 呼叫時機：GASH 儲值入帳成功、遊戲下注交易完成後。
function applyVipAutoUpgrade(userId, { settings = settingsMap() } = {}) {
  const config = vipRulesConfig(settings)
  if (!config.enabled) return null
  const user = db.prepare('SELECT vip_level FROM users WHERE id = ?').get(userId)
  if (!user) return null
  const current = clampInt(user.vip_level, 1, 6, 1)
  let target = current
  // 首儲：只要曾有成功入帳的儲值，至少升到後台設定的保底等級（預設 VIP3）。
  if (config.firstDepositLevel > target && hasSuccessfulDeposit(userId)) target = config.firstDepositLevel
  const deposit = monthlyDepositAmount(userId)
  for (const rule of config.depositThresholds) {
    if (rule.amount > 0 && deposit >= rule.amount && rule.level > target) target = rule.level
  }
  const bet = monthlyBetPoints(userId)
  for (const rule of config.betThresholds) {
    if (rule.points > 0 && bet >= rule.points && rule.level > target) target = rule.level
  }
  if (target <= current) return { vipUpgraded: false, vipLevel: current, vipLabel: vipLevelLabel(current) }
  db.prepare('UPDATE users SET vip_level = ? WHERE id = ?').run(target, userId)
  return {
    vipUpgraded: true,
    previousLevel: current,
    vipLevel: target,
    vipLabel: vipLevelLabel(target),
  }
}

// ---- 儲值送彩金（規則由後台「儲值彩金」維護） ----
const depositBonusRuleView = (row) => ({
  id: row.id,
  name: row.name,
  kind: row.kind,
  minAmount: Number(row.min_amount) || 0,
  rewardType: row.reward_type,
  rewardValue: Number(row.reward_value) || 0,
  maxRewardPoints: Number(row.max_reward_points) || 0,
  enabled: row.is_enabled === 1,
  createdAt: row.created_at,
})

// 依啟用中的規則發放儲值彩金；同一訂單同一規則只發一次（deposit_bonus_claims）。
// percent 規則：彩金 = 儲值金額 × 比例（TWD），再依點數匯率換成點數；fixed 規則：固定點數。
function applyDepositBonus(userId, order) {
  const rules = db.prepare('SELECT * FROM deposit_bonus_rules WHERE is_enabled = 1 ORDER BY id').all()
  if (!rules.length) return { pointsAwarded: 0, claims: [] }
  const hasPriorSuccess = Boolean(db.prepare(`
    SELECT 1 FROM gash_orders WHERE user_id = ? AND status = 'SUCCESS' AND order_id != ? LIMIT 1
  `).get(userId, order.order_id))
  const amount = Number(order.amount) || 0
  const insertClaim = db.prepare(`
    INSERT OR IGNORE INTO deposit_bonus_claims (rule_id, order_id, user_id, points)
    VALUES (?, ?, ?, ?)
  `)
  let total = 0
  const claims = []
  for (const rule of rules) {
    if (rule.kind === 'first' && hasPriorSuccess) continue
    if (amount < Number(rule.min_amount)) continue
    let points = rule.reward_type === 'percent'
      ? amountToGashPoints(amount * (Math.max(0, Number(rule.reward_value)) / 100))
      : Math.trunc(Number(rule.reward_value))
    if (Number(rule.max_reward_points) > 0) points = Math.min(points, Math.trunc(Number(rule.max_reward_points)))
    if (!Number.isFinite(points) || points <= 0) continue
    const claim = insertClaim.run(rule.id, order.order_id, userId, points)
    if (!claim.changes) continue
    addPoints(userId, points, 'deposit_bonus', `儲值彩金：${rule.name}（+${points} 點）`)
    total += points
    claims.push({ ruleId: rule.id, name: rule.name, points })
  }
  return { pointsAwarded: total, claims }
}

// ---- 聊天頻道 ----
// 函式宣告會提升，/api/site 可先取用 chatEnabled()。
function chatEnabled(settings = settingsMap()) {
  return settings.chatEnabled !== '0'
}

// 禁言狀態：chat_muted_until 為 SQLite UTC 時間字串。
function chatMuteActive(user) {
  if (!user?.chat_muted_until) return false
  const untilMs = new Date(`${String(user.chat_muted_until).replace(' ', 'T')}Z`).getTime()
  return Number.isFinite(untilMs) && untilMs > Date.now()
}

const chatMessageView = (row) => ({
  id: row.id,
  kind: row.kind,
  content: row.content,
  userId: row.user_id || null,
  userName: row.kind === 'broadcast' ? '金探吉官方' : (row.display_name || '會員'),
  userVipLevel: row.kind === 'broadcast' ? 0 : clampInt(row.vip_level, 1, 6, 1),
  userVipLabel: row.kind === 'broadcast' ? '' : vipLevelLabel(row.vip_level),
  isDeleted: row.is_deleted === 1,
  createdAt: row.created_at,
})

// 週期廣播：讀取聊天訊息時檢查到期的自動廣播規則（不需額外計時器）。
function dispatchDueChatBroadcasts() {
  if (!chatEnabled()) return
  const rules = db.prepare('SELECT * FROM chat_broadcasts WHERE is_enabled = 1 ORDER BY id').all()
  const now = Date.now()
  const insertMessage = db.prepare("INSERT INTO chat_messages (user_id, kind, content) VALUES (NULL, 'broadcast', ?)")
  const markSent = db.prepare('UPDATE chat_broadcasts SET last_sent_at = CURRENT_TIMESTAMP WHERE id = ?')
  for (const rule of rules) {
    const base = rule.last_sent_at || rule.created_at
    const baseMs = new Date(`${String(base).replace(' ', 'T')}Z`).getTime()
    const intervalMs = Math.max(1, Number(rule.interval_minutes) || 30) * 60_000
    if (Number.isFinite(baseMs) && now - baseMs < intervalMs) continue
    insertMessage.run(rule.content)
    markSent.run(rule.id)
  }
}

const gameRow = (game) => ({
  id: game.id,
  name: game.name,
  category: game.category,
  provider: game.provider,
  artwork: game.artwork,
  description: game.description,
  launchUrl: game.launch_url,
  sortOrder: game.sort_order,
})

app.get('/api/health', (_req, res) => res.json({ status: 'ok', environment: isProduction ? 'production' : 'development' }))

// 前端用此決定要不要顯示「手機登入」頁籤：未設定簡訊商（mock 且未開 SMS_DEV_ECHO）就不顯示。
app.get('/api/auth/methods', (_req, res) => {
  res.json({
    methods: {
      password: true,
      line: lineConfigured,
      sms: isSmsConfigured || smsDevEcho,
    },
    smsProvider,
  })
})

app.get('/api/site', (_req, res) => {
  const settings = settingsMap()
  res.json({
    settings: {
      announcement: settings.announcement || '',
      maintenanceMode: settings.maintenanceMode === '1',
      // 前台會員中心需依後台設定顯示「綁定送多少點、升到哪個 VIP」。
      phoneBind: phoneBindRewardConfig(settings),
      // 聊天頻道開關：關閉後前台隱藏聊天入口，API 也拒絕發言。
      chat: { enabled: chatEnabled(settings) },
    },
    banners: db.prepare(`
      SELECT id, title, subtitle FROM banners WHERE is_enabled = 1 ORDER BY id DESC LIMIT 8
    `).all(),
    categories,
  })
})

app.get('/api/me', (req, res) => {
  const user = currentUser(req)
  return res.json({ user: user ? toPublicUser(user) : null })
})

app.patch('/api/me', requireUser, (req, res) => {
  const displayName = text(req.body.displayName, 40)
  if (displayName.length < 2) return res.status(400).json({ error: '暱稱需為 2 至 40 個字元。' })
  db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(displayName, req.user.id)
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)
  res.json({ user: toPublicUser(user) })
})

app.get('/api/games', (req, res) => {
  const category = text(req.query.category, 20)
  const keyword = text(req.query.q, 40).toLowerCase()
  const games = db.prepare(`
    SELECT id, name, category, provider, artwork, description, sort_order
    FROM games WHERE is_enabled = 1 ORDER BY sort_order ASC, id DESC
  `).all()
  const filtered = games.filter((game) => (
    (!category || category === '全部' || game.category === category)
    && (!keyword || `${game.name} ${game.provider}`.toLowerCase().includes(keyword))
  ))
  res.json({ games: filtered.map(gameRow), categories })
})

app.get('/api/games/:id', (req, res) => {
  const id = parseId(req.params.id)
  if (!id) return res.status(400).json({ error: '遊戲編號無效。' })
  const game = db.prepare('SELECT * FROM games WHERE id = ? AND is_enabled = 1').get(id)
  if (!game) return res.status(404).json({ error: '找不到這款遊戲。' })
  res.json({ game: gameRow(game) })
})

app.post('/api/games/:id/launch', requireUser, (req, res) => {
  const id = parseId(req.params.id)
  if (!id) return res.status(400).json({ error: '遊戲編號無效。' })
  const game = db.prepare('SELECT * FROM games WHERE id = ? AND is_enabled = 1').get(id)
  if (!game) return res.status(404).json({ error: '這款遊戲目前未開放。' })
  const settings = settingsMap()
  if (settings.maintenanceMode === '1') return res.status(423).json({ error: '平台維護中，請稍後再試。' })
  if (!game.launch_url) {
    return res.status(409).json({ error: '這款遊戲尚未完成遊戲供應商串接，無法啟動。' })
  }
  return res.json({ launchUrl: game.launch_url, game: gameRow(game) })
})

app.get('/api/banners', (_req, res) => {
  const banners = db.prepare(`
    SELECT id, title, subtitle FROM banners WHERE is_enabled = 1 ORDER BY id DESC LIMIT 8
  `).all()
  res.json({ banners })
})

app.post('/api/auth/register', registrationLimiter, (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase()
  const displayName = String(req.body.displayName || '').trim()
  const password = String(req.body.password || '')
  const referralCode = String(req.body.referralCode || '').trim().toUpperCase()
  if (!isEmail(email)) return res.status(400).json({ error: '請輸入有效的電子郵件。' })
  if (displayName.length < 2 || displayName.length > 40) return res.status(400).json({ error: '暱稱需為 2 至 40 個字元。' })
  if (password.length < 10 || password.length > 128) return res.status(400).json({ error: '密碼需為 10 至 128 個字元。' })
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) return res.status(409).json({ error: '此電子郵件已註冊。' })

  const referrer = referralCode
    ? db.prepare('SELECT id FROM users WHERE referral_code = ?').get(referralCode)
    : null
  if (referralCode && !referrer) return res.status(400).json({ error: '推薦碼無效，請確認後再試。' })

  try {
    const newUserId = db.transaction(() => {
      const id = createUser({ email, displayName, password })
      if (referrer) {
        db.prepare(`
          INSERT INTO referrals (referrer_id, referred_id, referral_code)
          VALUES (?, ?, ?)
        `).run(referrer.id, id, referralCode)
      }
      return id
    })()
    createSession(newUserId, res)
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(newUserId)
    return res.status(201).json({ user: toPublicUser(user) })
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: '此電子郵件已註冊。' })
    console.error('Registration failed:', error)
    return res.status(500).json({ error: '建立帳號失敗，請稍後再試。' })
  }
})

app.post('/api/auth/login', loginLimiter, (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase()
  const password = String(req.body.password || '')
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email)
  if (!user || !verifyPassword(user, password)) return res.status(401).json({ error: '電子郵件或密碼不正確。' })
  const blocked = accountBlockedMessage(user)
  if (blocked) return res.status(403).json({ error: blocked })
  createSession(user.id, res)
  return res.json({ user: toPublicUser(user) })
})

// ---- LINE Login（Authorization Code Flow）----
// 回呼網址預設由請求網域組出（開發：http://localhost:4173、正式：https://ktj.ktj888.com），
// 必須與 LINE Developers 後台註冊的 Callback URL 完全一致，必要時以 LINE_CALLBACK_URL 覆寫。
const lineCallbackUri = (req) => (
  lineCallbackUrl || `${req.protocol}://${req.get('host')}/api/auth/line/callback`
)

// 登入完成後要導回的網站（官網或前台）。只接受白名單來源，避免 open redirect。
// 導回網址存在 HttpOnly Cookie，回呼時不再信任 query。
const lineReturnCookie = 'ktj_line_return'
const lineReturnOrigins = () => {
  const configured = ['LINE_RETURN_ORIGINS', 'VITE_PLAYER_URL', 'VITE_OFFICIAL_URL', 'VITE_ADMIN_URL']
    .flatMap((key) => String(process.env[key] || '').split(','))
    .map((value) => value.trim())
    .filter(Boolean)
    .map((value) => {
      try {
        return new URL(value).origin
      } catch {
        return ''
      }
    })
  return new Set([...allowedOrigins.filter((origin) => origin !== '*'), ...configured.filter(Boolean)])
}
const resolveLineReturn = (raw) => {
  const value = String(raw || '').trim()
  if (!value) return ''
  try {
    const target = new URL(value)
    if (!['https:', 'http:'].includes(target.protocol)) return ''
    return lineReturnOrigins().has(target.origin) ? target.toString() : ''
  } catch {
    return ''
  }
}
const lineRedirect = (target, result) => {
  if (!target) return `/?line=${result}`
  const url = new URL(target)
  url.searchParams.set('line', result)
  return url.toString()
}

app.get('/api/auth/line', lineLoginLimiter, (req, res) => {
  const returnTo = resolveLineReturn(req.query.returnTo)
  if (!lineConfigured) {
    console.warn('LINE login is not configured: set LINE_CHANNEL_ID and LINE_CHANNEL_SECRET.')
    return res.redirect(302, lineRedirect(returnTo, 'unavailable'))
  }
  const state = randomBytes(16).toString('hex')
  res.cookie(lineStateCookie, state, { ...cookieOptions, maxAge: lineStateLifetimeMs })
  if (returnTo) {
    res.cookie(lineReturnCookie, returnTo, { ...cookieOptions, maxAge: lineStateLifetimeMs })
  } else {
    res.clearCookie(lineReturnCookie, cookieOptions)
  }
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: lineChannelId,
    redirect_uri: lineCallbackUri(req),
    state,
    scope: 'profile',
  })
  return res.redirect(302, `https://access.line.me/oauth2/v2.1/authorize?${params.toString()}`)
})

app.get('/api/auth/line/callback', lineLoginLimiter, async (req, res) => {
  // 導回網址由發起登入時寫入 Cookie（已驗過白名單），此處不再接受 query 指定。
  const returnTo = resolveLineReturn(cookieValue(req, lineReturnCookie))
  res.clearCookie(lineReturnCookie, cookieOptions)
  const fail = (reason) => res.redirect(302, lineRedirect(returnTo, reason))
  if (!lineConfigured) return fail('unavailable')

  const expectedState = cookieValue(req, lineStateCookie)
  res.clearCookie(lineStateCookie, cookieOptions)
  const state = String(req.query.state || '')
  const stateMatches = Boolean(expectedState)
    && state.length === expectedState.length
    && timingSafeEqual(Buffer.from(state), Buffer.from(expectedState))
  if (!stateMatches) return fail('state')
  if (req.query.error) return fail('cancelled')

  const code = String(req.query.code || '')
  if (!code) return fail('cancelled')

  try {
    const tokenResponse = await fetch('https://api.line.me/oauth2/v2.1/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: lineCallbackUri(req),
        client_id: lineChannelId,
        client_secret: lineChannelSecret,
      }),
    })
    if (!tokenResponse.ok) {
      console.error('LINE token exchange failed:', tokenResponse.status, await tokenResponse.text())
      return fail('token')
    }
    const token = await tokenResponse.json()

    const profileResponse = await fetch('https://api.line.me/v2/profile', {
      headers: { Authorization: `Bearer ${token.access_token}` },
    })
    if (!profileResponse.ok) {
      console.error('LINE profile request failed:', profileResponse.status)
      return fail('profile')
    }
    const profile = await profileResponse.json()
    const lineUserId = String(profile.userId || '')
    if (!lineUserId) return fail('profile')

    const user = findOrCreateLineUser({
      lineUserId,
      displayName: profile.displayName,
      pictureUrl: profile.pictureUrl || '',
    })
    if (accountBlockedMessage(user)) return fail('inactive')
    createSession(user.id, res)
    return res.redirect(302, lineRedirect(returnTo, 'ok'))
  } catch (error) {
    console.error('LINE login failed:', error)
    return fail('error')
  }
})

app.post('/api/auth/logout', (req, res) => {
  const token = cookieValue(req, cookieName)
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenDigest(token))
  clearSessionCookie(res)
  return res.json({ success: true })
})

// ---- 簡訊驗證碼登入 ----
// 規則：手機需先由後台綁定會員才能登入；同一門號 60 秒冷卻、每小時最多 5 封、驗證碼錯 5 次失效。
const smsCodeHash = (phone, code) => createHash('sha256').update(`${phone}:${code}`).digest('hex')

app.post('/api/auth/sms/request', smsRequestLimiter, async (req, res) => {
  // 正式環境未設定簡訊商時直接拒絕，避免「顯示已發送但收不到簡訊」。
  if (!isSmsConfigured && !smsDevEcho) {
    return res.status(503).json({ error: '簡訊登入尚未啟用，請聯繫客服。' })
  }
  const phone = normalizePhone(req.body.phone)
  if (!phone) return res.status(400).json({ error: '請輸入手機號碼（例如 0912345678）。' })

  const member = db.prepare("SELECT id FROM users WHERE phone = ? AND role = 'member'").get(phone)
  if (!member) {
    return res.status(404).json({ error: '此手機尚未綁定會員帳號，請聯繫客服協助綁定。' })
  }

  const last = db.prepare('SELECT created_at FROM sms_codes WHERE phone = ? ORDER BY id DESC LIMIT 1').get(phone)
  if (last) {
    const lastAt = new Date(`${String(last.created_at).replace(' ', 'T')}Z`).getTime()
    if (Number.isFinite(lastAt) && Date.now() - lastAt < smsResendCooldownMs) {
      return res.status(429).json({ error: '驗證碼已發送，請 60 秒後再試。' })
    }
  }
  const sentLastHour = db.prepare(`
    SELECT COUNT(*) AS total FROM sms_codes
    WHERE phone = ? AND julianday(created_at) > julianday('now', '-1 hour')
  `).get(phone).total
  if (sentLastHour >= smsHourlyLimit) {
    return res.status(429).json({ error: '此號碼驗證碼發送次數過多，請稍後再試。' })
  }

  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  db.prepare(`
    INSERT INTO sms_codes (phone, code_hash, purpose, expires_at, request_ip)
    VALUES (?, ?, 'login', ?, ?)
  `).run(phone, smsCodeHash(phone, code), new Date(Date.now() + smsCodeTtlMs).toISOString(), String(req.ip || ''))

  const message = `金探吉 驗證碼 ${code}，5 分鐘內有效，請勿提供給他人。`
  try {
    await sendSms({ phone, message })
  } catch (error) {
    console.error('SMS send failed:', error.message)
    return res.status(502).json({ error: '簡訊發送失敗，請稍後再試或聯繫客服。' })
  }

  return res.json({
    sent: true,
    expiresIn: smsCodeTtlMs / 1000,
    provider: smsProvider,
    // 僅在開發環境或明確開啟 SMS_DEV_ECHO 時回傳，方便在沒有簡訊商時測試。
    ...(smsDevEcho ? { devCode: code } : {}),
  })
})

app.post('/api/auth/sms/verify', smsVerifyLimiter, (req, res) => {
  const phone = normalizePhone(req.body.phone)
  const code = String(req.body.code ?? '').replace(/\D/g, '')
  if (!phone) return res.status(400).json({ error: '請輸入手機號碼（例如 0912345678）。' })
  if (code.length !== 6) return res.status(400).json({ error: '請輸入 6 位數驗證碼。' })

  const record = db.prepare(`
    SELECT * FROM sms_codes WHERE phone = ? AND purpose = 'login' AND consumed_at IS NULL
    ORDER BY id DESC LIMIT 1
  `).get(phone)
  if (!record) return res.status(400).json({ error: '請先取得驗證碼。' })
  if (new Date(record.expires_at).getTime() < Date.now()) {
    return res.status(400).json({ error: '驗證碼已過期，請重新取得。' })
  }
  if (record.attempts >= smsMaxAttempts) {
    return res.status(429).json({ error: '驗證碼嘗試次數過多，請重新取得。' })
  }

  const expected = smsCodeHash(phone, code)
  const matched = expected.length === record.code_hash.length
    && timingSafeEqual(Buffer.from(expected), Buffer.from(record.code_hash))
  if (!matched) {
    db.prepare('UPDATE sms_codes SET attempts = attempts + 1 WHERE id = ?').run(record.id)
    return res.status(401).json({ error: '驗證碼不正確。' })
  }
  db.prepare('UPDATE sms_codes SET consumed_at = CURRENT_TIMESTAMP WHERE id = ?').run(record.id)

  const user = db.prepare("SELECT * FROM users WHERE phone = ? AND role = 'member'").get(phone)
  if (!user) return res.status(404).json({ error: '此手機尚未綁定會員帳號，請聯繫客服。' })
  const blocked = accountBlockedMessage(user)
  if (blocked) return res.status(403).json({ error: blocked })

  createSession(user.id, res)
  return res.json({ user: toPublicUser(user) })
})

// ---- 會員自助綁定手機 ----
// 前台會員中心可直接綁定，流程與簡訊登入相同：先送驗證碼，再以驗證碼確認。
// 驗證碼以 purpose='bind' 區隔，避免與登入驗證碼混用。
const phoneTakenByOther = (phone, userId) => db.prepare('SELECT id FROM users WHERE phone = ? AND id != ?')
  .get(phone, userId)

app.post('/api/me/phone/request', requireUser, smsRequestLimiter, async (req, res) => {
  if (!isSmsConfigured && !smsDevEcho) {
    return res.status(503).json({ error: '簡訊服務尚未啟用，請聯繫客服協助綁定。' })
  }
  const phone = normalizePhone(req.body.phone)
  if (!phone) return res.status(400).json({ error: '請輸入手機號碼（例如 0912345678）。' })
  if (req.user.phone === phone) return res.status(400).json({ error: '這支號碼已經是您綁定的手機。' })
  if (phoneTakenByOther(phone, req.user.id)) {
    return res.status(409).json({ error: '此手機號碼已綁定其他會員。' })
  }

  const last = db.prepare('SELECT created_at FROM sms_codes WHERE phone = ? ORDER BY id DESC LIMIT 1').get(phone)
  if (last) {
    const lastAt = new Date(`${String(last.created_at).replace(' ', 'T')}Z`).getTime()
    if (Number.isFinite(lastAt) && Date.now() - lastAt < smsResendCooldownMs) {
      return res.status(429).json({ error: '驗證碼已發送，請 60 秒後再試。' })
    }
  }
  const sentLastHour = db.prepare(`
    SELECT COUNT(*) AS total FROM sms_codes
    WHERE phone = ? AND julianday(created_at) > julianday('now', '-1 hour')
  `).get(phone).total
  if (sentLastHour >= smsHourlyLimit) {
    return res.status(429).json({ error: '此號碼驗證碼發送次數過多，請稍後再試。' })
  }

  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  db.prepare(`
    INSERT INTO sms_codes (phone, code_hash, purpose, expires_at, request_ip)
    VALUES (?, ?, 'bind', ?, ?)
  `).run(phone, smsCodeHash(phone, code), new Date(Date.now() + smsCodeTtlMs).toISOString(), String(req.ip || ''))

  const message = `金探吉 手機綁定驗證碼 ${code}，5 分鐘內有效，請勿提供給他人。`
  try {
    await sendSms({ phone, message })
  } catch (error) {
    console.error('SMS bind send failed:', error.message)
    return res.status(502).json({ error: '簡訊發送失敗，請稍後再試或聯繫客服。' })
  }

  return res.json({
    sent: true,
    expiresIn: smsCodeTtlMs / 1000,
    provider: smsProvider,
    ...(smsDevEcho ? { devCode: code } : {}),
  })
})

app.post('/api/me/phone/verify', requireUser, smsVerifyLimiter, (req, res) => {
  const phone = normalizePhone(req.body.phone)
  const code = String(req.body.code ?? '').replace(/\D/g, '')
  if (!phone) return res.status(400).json({ error: '請輸入手機號碼（例如 0912345678）。' })
  if (code.length !== 6) return res.status(400).json({ error: '請輸入 6 位數驗證碼。' })

  const record = db.prepare(`
    SELECT * FROM sms_codes WHERE phone = ? AND purpose = 'bind' AND consumed_at IS NULL
    ORDER BY id DESC LIMIT 1
  `).get(phone)
  if (!record) return res.status(400).json({ error: '請先取得驗證碼。' })
  if (new Date(record.expires_at).getTime() < Date.now()) {
    return res.status(400).json({ error: '驗證碼已過期，請重新取得。' })
  }
  if (record.attempts >= smsMaxAttempts) {
    return res.status(429).json({ error: '驗證碼嘗試次數過多，請重新取得。' })
  }

  const expected = smsCodeHash(phone, code)
  const matched = expected.length === record.code_hash.length
    && timingSafeEqual(Buffer.from(expected), Buffer.from(record.code_hash))
  if (!matched) {
    db.prepare('UPDATE sms_codes SET attempts = attempts + 1 WHERE id = ?').run(record.id)
    return res.status(401).json({ error: '驗證碼不正確。' })
  }
  if (phoneTakenByOther(phone, req.user.id)) {
    return res.status(409).json({ error: '此手機號碼已綁定其他會員。' })
  }

  const reward = db.transaction(() => {
    db.prepare('UPDATE sms_codes SET consumed_at = CURRENT_TIMESTAMP WHERE id = ?').run(record.id)
    db.prepare('UPDATE users SET phone = ? WHERE id = ?').run(phone, req.user.id)
    // 綁定成功立即套用後台設定的自動派點與 VIP 升級。
    return grantPhoneBindRewards(req.user.id)
  })()
  writeAudit(
    req.user,
    'member.self_bind_phone',
    'member',
    req.user.id,
    `${maskPhone(phone)}｜+${reward.pointsAwarded} 點｜${reward.vipLabel}`,
  )
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)
  return res.json({ user: toPublicUser(user), reward })
})

app.delete('/api/me/phone', requireUser, (req, res) => {
  if (!req.user.phone) return res.status(400).json({ error: '目前沒有綁定手機。' })
  db.prepare('UPDATE users SET phone = NULL WHERE id = ?').run(req.user.id)
  writeAudit(req.user, 'member.self_unbind_phone', 'member', req.user.id, maskPhone(req.user.phone))
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)
  return res.json({ user: toPublicUser(user) })
})

app.post('/api/auth/password', requireUser, (req, res) => {
  const currentPassword = String(req.body.currentPassword || '')
  const newPassword = String(req.body.newPassword || '')
  if (!verifyPassword(req.user, currentPassword)) return res.status(400).json({ error: '目前密碼不正確。' })
  if (newPassword.length < 10 || newPassword.length > 128) return res.status(400).json({ error: '新密碼需為 10 至 128 個字元。' })
  if (newPassword === currentPassword) return res.status(400).json({ error: '新密碼不可與目前密碼相同。' })
  const { salt, passwordHash } = hashPassword(newPassword)
  db.prepare('UPDATE users SET password_salt = ?, password_hash = ? WHERE id = ?').run(salt, passwordHash, req.user.id)
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(
    req.user.id,
    tokenDigest(cookieValue(req, cookieName) || ''),
  )
  res.json({ success: true })
})

app.get('/api/wallet', requireUser, (req, res) => {
  const entries = db.prepare(`
    SELECT id, entry_type AS type, amount, balance_after AS balanceAfter,
           description, created_at AS createdAt
    FROM wallet_ledger WHERE user_id = ? ORDER BY id DESC LIMIT 30
  `).all(req.user.id)
  res.json({ entries })
})

app.post('/api/wallet/test-topup', requireUser, (req, res) => {
  if (isProduction) return res.status(404).json({ error: '測試儲值僅在開發環境提供。' })
  const amount = Number(req.body.amount)
  if (![1000, 3000, 5000].includes(amount)) return res.status(400).json({ error: '請選擇有效的測試點數方案。' })
  const balance = addPoints(req.user.id, amount, 'test_topup', '開發環境測試儲值')
  res.json({ balance })
})

app.get('/api/referrals', requireUser, (req, res) => {
  const invited = db.prepare(`
    SELECT users.display_name AS displayName, referrals.reward_status AS rewardStatus,
           referrals.created_at AS createdAt
    FROM referrals JOIN users ON users.id = referrals.referred_id
    WHERE referrals.referrer_id = ? ORDER BY referrals.id DESC
  `).all(req.user.id)
  res.json({ referrals: invited })
})

// ---- PGA 遊戲供應商整合 ----
const toStoredText = (value) => {
  if (value === undefined || value === null) return ''
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}
const parseStoredText = (value) => {
  if (!value) return null
  try {
    return JSON.parse(value)
  } catch {
    return value
  }
}

// 金流回調：先原樣收下並保存；GASH 主動通知（data=BASE64(TRANS)）會轉交 GASH 流程處理並依規格回覆。
app.all('/api/payment/callback', (req, res) => {
  try {
    const result = db.prepare(`
      INSERT INTO payment_callbacks (method, ip, content_type, query_data, body_data)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      req.method,
      String(req.ip || ''),
      String(req.headers['content-type'] || ''),
      toStoredText(req.query),
      toStoredText(req.body),
    )
    console.info(`Payment callback #${result.lastInsertRowid} stored (${req.method} from ${req.ip})`)
  } catch (error) {
    console.error('Payment callback failed:', error)
    return res.status(500).json({ success: false })
  }

  const gashNotify = req.body?.data ? decodeTrans(req.body.data) : null
  if (gashNotify?.trans?.MSG_TYPE === '0110') return respondGashNotify(req, res, gashNotify)
  return res.json({ success: true })
})

const pgaSignatureValid = (req) => {
  const timestamp = String(req.get('X-Agg-Timestamp') || '')
  const signature = String(req.get('X-Agg-Signature') || '').toLowerCase()
  const timestampNumber = Number(timestamp)
  if (!pgaConfig.apiSecret || !timestamp || !req.rawBody) return false
  if (!Number.isFinite(timestampNumber) || Math.abs(Date.now() - timestampNumber) > 300_000) return false
  const expected = createHmac('sha256', pgaConfig.apiSecret)
    .update(`${timestamp}.`)
    .update(req.rawBody)
    .digest('hex')
  const provided = Buffer.from(signature)
  const wanted = Buffer.from(expected)
  return provided.length === wanted.length && timingSafeEqual(provided, wanted)
}
const pgaPlayer = (playerId) => {
  const match = /^ktj(\d+)$/.exec(String(playerId || ''))
  if (!match) return null
  return db.prepare('SELECT * FROM users WHERE id = ?').get(Number(match[1])) || null
}
const pgaCurrency = (req) => String(req.body?.currency || pgaConfig.currency)
const currentPgaBalance = (userId) => pointsToAmount(
  db.prepare('SELECT points FROM users WHERE id = ?').get(userId)?.points || 0,
)
// 廠商計價單位 ↔ 站台幣別：bole 是 TWD2（1 TWD = 1000 單位），其餘廠商 1:1。
const toVendorAmount = (amount, scale) => (scale === 1 ? String(amount ?? '') : (Number(amount) * scale).toFixed(2))
const fromVendorAmount = (amount, scale) => (scale === 1 ? amount : (Number(amount) / scale).toFixed(6))
const vendorAmountScale = (req) => pgaAmountScale(req.body?.gameCode)
const findPgaTx = (txId) => db.prepare('SELECT * FROM pga_wallet_transactions WHERE tx_id = ?').get(txId)
const recordPgaTx = (txId, userId, kind, delta, currency, code, balance, payload, status = 'APPLIED') => {
  db.prepare(`
    INSERT OR REPLACE INTO pga_wallet_transactions
      (tx_id, user_id, kind, points_delta, currency, response_code, response_balance, payload, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(txId, userId, kind, delta, currency, code, balance, JSON.stringify(payload || {}), status)
}

const handlePgaBalance = (req, res) => {
  if (!pgaSignatureValid(req)) return res.json({ code: 'INVALID_SIGNATURE' })
  const user = pgaPlayer(req.body?.playerId)
  if (!user) return res.json({ code: 'PLAYER_NOT_FOUND' })
  const balance = toVendorAmount(pointsToAmount(user.points), vendorAmountScale(req))
  return res.json({ code: 'OK', balance, currency: pgaCurrency(req) })
}

const handlePgaTransaction = (req, res) => {
  if (!pgaSignatureValid(req)) return res.json({ code: 'INVALID_SIGNATURE' })
  const txId = String(req.body?.txId || '')
  if (!txId) return res.json({ code: 'VALIDATION_ERROR' })
  const currency = pgaCurrency(req)
  const replay = findPgaTx(txId)
  if (replay) return res.json({ code: replay.response_code, balance: replay.response_balance, currency: replay.currency })

  const user = pgaPlayer(req.body?.playerId)
  if (!user) return res.json({ code: 'PLAYER_NOT_FOUND' })

  const debitAmount = req.body?.debit?.amount
  const creditAmount = req.body?.credit?.amount
  const scale = vendorAmountScale(req)
  const debitPoints = debitAmount ? amountToPoints(fromVendorAmount(debitAmount, scale)) : 0
  const creditPoints = creditAmount ? amountToPoints(fromVendorAmount(creditAmount, scale)) : 0
  const kind = debitPoints && creditPoints ? 'BET_WIN' : debitPoints ? 'BET' : creditPoints ? 'WIN' : 'STATS'

  if (debitPoints > 0 && user.points + creditPoints - debitPoints < 0) {
    const balance = toVendorAmount(currentPgaBalance(user.id), scale)
    recordPgaTx(txId, user.id, kind, 0, currency, 'INSUFFICIENT_FUNDS', balance, req.body, 'REJECTED')
    return res.json({ code: 'INSUFFICIENT_FUNDS', balance, currency })
  }

  try {
    const balance = db.transaction(() => {
      if (creditPoints > 0) {
        addPoints(user.id, creditPoints, 'game_win', `遊戲派彩 ${fromVendorAmount(creditAmount, scale)} ${currency}`)
      }
      if (debitPoints > 0) {
        addPoints(user.id, -debitPoints, 'game_bet', `遊戲下注 ${fromVendorAmount(debitAmount, scale)} ${currency}`)
      }
      const latest = toVendorAmount(currentPgaBalance(user.id), scale)
      recordPgaTx(txId, user.id, kind, creditPoints - debitPoints, currency, 'OK', latest, req.body)
      return latest
    })()
    // 下注後檢查當月累積押注是否達到更高 VIP 門檻（只升不降）。
    if (debitPoints > 0) {
      try {
        applyVipAutoUpgrade(user.id)
      } catch (error) {
        console.error('VIP auto upgrade failed:', error)
      }
    }
    return res.json({ code: 'OK', balance, currency })
  } catch (error) {
    console.error('PGA transaction failed:', error)
    return res.json({ code: 'RETRYABLE_ERROR' })
  }
}

const handlePgaRollback = (req, res) => {
  if (!pgaSignatureValid(req)) return res.json({ code: 'INVALID_SIGNATURE' })
  const txId = String(req.body?.txId || '')
  const refTxId = String(req.body?.refTxId || '')
  if (!txId) return res.json({ code: 'VALIDATION_ERROR' })
  const currency = pgaCurrency(req)
  const replay = findPgaTx(txId)
  if (replay) return res.json({ code: replay.response_code, balance: replay.response_balance, currency: replay.currency })

  const user = pgaPlayer(req.body?.playerId)
  if (!user) return res.json({ code: 'PLAYER_NOT_FOUND' })

  const original = refTxId ? findPgaTx(refTxId) : null
  if (!original || original.status === 'ROLLED_BACK') {
    const balance = toVendorAmount(currentPgaBalance(user.id), vendorAmountScale(req))
    recordPgaTx(txId, user.id, 'ROLLBACK', 0, currency, 'OK', balance, req.body)
    return res.json({ code: 'OK', balance, currency })
  }

  try {
    const balance = db.transaction(() => {
      const current = db.prepare('SELECT points FROM users WHERE id = ?').get(user.id)
      const next = Math.max(0, current.points - original.points_delta)
      const delta = next - current.points
      db.prepare('UPDATE users SET points = ? WHERE id = ?').run(next, user.id)
      db.prepare(`
        INSERT INTO wallet_ledger (user_id, entry_type, amount, balance_after, description)
        VALUES (?, 'game_rollback', ?, ?, ?)
      `).run(user.id, delta, next, `遊戲沖銷 ${refTxId}`)
      db.prepare('UPDATE pga_wallet_transactions SET status = ? WHERE tx_id = ?').run('ROLLED_BACK', refTxId)
      const latest = toVendorAmount(pointsToAmount(next), vendorAmountScale(req))
      recordPgaTx(txId, user.id, 'ROLLBACK', delta, currency, 'OK', latest, req.body)
      return latest
    })()
    return res.json({ code: 'OK', balance, currency })
  } catch (error) {
    console.error('PGA rollback failed:', error)
    return res.json({ code: 'RETRYABLE_ERROR' })
  }
}

for (const walletBase of ['/api/payment/callback', '/api/pga/wallet']) {
  app.post(`${walletBase}/balance`, handlePgaBalance)
  app.post(`${walletBase}/transaction`, handlePgaTransaction)
  app.post(`${walletBase}/rollback`, handlePgaRollback)
}

const gameOrderIdPattern = /^[A-Za-z0-9_-]{8,32}$/
const makeGameOrderId = (direction, userId, requestId) => {
  if (requestId === undefined || requestId === null || requestId === '') {
    return `${direction}${userId}-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`
  }
  const value = String(requestId)
  return gameOrderIdPattern.test(value) ? `${direction}${userId}-${value}` : null
}
const findTransfer = (orderId) => db.prepare('SELECT * FROM pga_transfers WHERE order_id = ?').get(orderId)
const toPublicTransfer = (row) => ({
  orderId: row.order_id,
  direction: row.direction,
  points: row.points,
  amount: row.amount,
  currency: row.currency,
  status: row.status,
  txId: row.tx_id,
  balance: row.balance,
  errorCode: row.error_code,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})
const sendPgaError = (res, error) => {
  if (error instanceof PgaApiError) {
    return res.status(502).json({
      error: error.code,
      message: error.message,
      traceId: error.traceId,
      retryable: error.retryable,
    })
  }
  console.error('PGA request failed:', error)
  return res.status(500).json({ error: 'GAME_PROVIDER_ERROR' })
}
const failDeposit = (orderId, code, data) => db.transaction(() => {
  const current = findTransfer(orderId)
  if (!current || current.status !== 'PENDING') return current
  addPoints(current.user_id, current.points, 'game_deposit_refund', `遊戲轉入失敗退款（${code}）`)
  db.prepare(`
    UPDATE pga_transfers SET status = 'FAILED', error_code = ?, response = ?, updated_at = CURRENT_TIMESTAMP
    WHERE order_id = ?
  `).run(code, JSON.stringify(data ?? {}), orderId)
  return findTransfer(orderId)
})()
const settleDeposit = (orderId, data) => {
  const current = findTransfer(orderId)
  if (!current || current.status !== 'PENDING') return current
  db.prepare(`
    UPDATE pga_transfers SET status = 'SUCCESS', tx_id = ?, balance = ?, response = ?, updated_at = CURRENT_TIMESTAMP
    WHERE order_id = ?
  `).run(data.txId ?? null, data.balance ?? null, JSON.stringify(data), orderId)
  return findTransfer(orderId)
}
const settleWithdraw = (orderId, data) => db.transaction(() => {
  const current = findTransfer(orderId)
  if (!current || current.status !== 'PENDING') return current
  const amount = String(data.amount ?? current.amount)
  const points = amountToPoints(amount)
  addPoints(current.user_id, points, 'game_withdraw', `遊戲錢包轉出 ${amount} ${current.currency}`)
  db.prepare(`
    UPDATE pga_transfers
    SET status = 'SUCCESS', points = ?, amount = ?, tx_id = ?, balance = ?, response = ?, updated_at = CURRENT_TIMESTAMP
    WHERE order_id = ?
  `).run(points, amount, data.txId ?? null, data.balance ?? null, JSON.stringify(data), orderId)
  return findTransfer(orderId)
})()
const failWithdraw = (orderId, code, data) => {
  const current = findTransfer(orderId)
  if (!current || current.status !== 'PENDING') return current
  db.prepare(`
    UPDATE pga_transfers SET status = 'FAILED', error_code = ?, response = ?, updated_at = CURRENT_TIMESTAMP
    WHERE order_id = ?
  `).run(code, JSON.stringify(data ?? {}), orderId)
  return findTransfer(orderId)
}
const reconcileTransfer = async (orderId) => {
  const current = findTransfer(orderId)
  if (!current || current.status !== 'PENDING') return current
  let order
  try {
    order = await pga.order(orderId)
  } catch {
    return current
  }
  if (order.code !== 'OK') return current
  if (order.status === 'SUCCESS') {
    return current.direction === 'DEPOSIT' ? settleDeposit(orderId, order) : settleWithdraw(orderId, order)
  }
  if (order.status === 'FAILED') {
    return current.direction === 'DEPOSIT'
      ? failDeposit(orderId, order.errorCode || 'FAILED', order)
      : failWithdraw(orderId, order.errorCode || 'FAILED', order)
  }
  return current
}

const catalogTtlMs = 60 * 60 * 1000
const safeParseJson = (value, fallback) => {
  try {
    return JSON.parse(value)
  } catch {
    return fallback
  }
}
let catalogSyncPromise = null
let catalogRetryAt = 0
const catalogSyncedAt = () => db.prepare('SELECT COALESCE(MAX(synced_at), 0) AS at FROM pga_games').get().at
const syncGameCatalog = () => {
  if (catalogSyncPromise) return catalogSyncPromise
  catalogSyncPromise = (async () => {
    const providerResponse = await pga.providers()
    if (providerResponse.code !== 'OK') {
      throw new PgaApiError(providerResponse.code, { traceId: providerResponse.traceId })
    }
    const providerRows = (providerResponse.providers || providerResponse.rows || []).filter(supportsCurrency)
    const games = []
    let cursor = null
    do {
      const gamesResponse = await pga.games({ limit: 1000, ...(cursor ? { cursor } : {}) })
      if (gamesResponse.code !== 'OK') {
        throw new PgaApiError(gamesResponse.code, { traceId: gamesResponse.traceId })
      }
      games.push(...(gamesResponse.rows || []).filter(supportsCurrency))
      cursor = gamesResponse.nextCursor || null
    } while (cursor)

    const syncedAt = Date.now()
    db.transaction(() => {
      db.prepare('DELETE FROM pga_providers').run()
      const insertProvider = db.prepare(`
        INSERT OR REPLACE INTO pga_providers (provider_id, name, types, icon_url, payload, synced_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `)
      for (const provider of providerRows) {
        const providerId = String(provider.providerId || '')
        if (!providerId) continue
        insertProvider.run(
          providerId,
          String(provider.name || ''),
          JSON.stringify(provider.types || []),
          String(provider.iconUrl || ''),
          JSON.stringify(provider),
          syncedAt,
        )
      }
      db.prepare('DELETE FROM pga_games').run()
      const insertGame = db.prepare(`
        INSERT OR REPLACE INTO pga_games
          (game_code, provider_id, name, name_zh, game_type, thumbnail_url, currencies, payload, synced_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      for (const game of games) {
        const gameCode = String(game.gameCode || '')
        if (!gameCode) continue
        insertGame.run(
          gameCode,
          String(game.providerId || ''),
          String(game.name || ''),
          game.nameZh || null,
          String(game.gameType || 'unknown'),
          String(game.thumbnailUrl || ''),
          JSON.stringify(game.currencies || []),
          JSON.stringify(game),
          syncedAt,
        )
      }
    })()
    return games.length
  })().finally(() => {
    catalogSyncPromise = null
  })
  return catalogSyncPromise
}

app.get('/api/game/catalog', async (_req, res) => {
  let stale = false
  const needsSync = isPgaConfigured() && Date.now() - catalogSyncedAt() > catalogTtlMs
  if (needsSync && Date.now() >= catalogRetryAt) {
    try {
      await syncGameCatalog()
    } catch (error) {
      stale = true
      catalogRetryAt = Date.now() + 5 * 60 * 1000
      console.warn('PGA catalog sync failed:', error.code || error.message)
    }
  } else if (needsSync) {
    stale = true
  }
  const games = db.prepare(`
    SELECT game_code AS gameCode, provider_id AS providerId, name, name_zh AS nameZh,
           game_type AS gameType, thumbnail_url AS thumbnailUrl, currencies
    FROM pga_games ORDER BY provider_id, name
  `).all()
    .map((row) => ({ ...row, currencies: safeParseJson(row.currencies, []) }))
    .filter(supportsCurrency)
  const providers = db.prepare(`
    SELECT provider_id AS providerId, name, types, icon_url AS iconUrl, payload
    FROM pga_providers ORDER BY name
  `).all()
    .map((row) => ({
      providerId: row.providerId,
      name: row.name,
      types: safeParseJson(row.types, []),
      iconUrl: row.iconUrl,
      currencies: safeParseJson(safeParseJson(row.payload, {}).currencies, []),
    }))
    .filter(supportsCurrency)
  res.json({ configured: isPgaConfigured(), stale, games, providers })
})

app.get('/api/game/config', requireUser, (req, res) => {
  res.json({
    enabled: isPgaConfigured(),
    walletMode: pgaConfig.walletMode,
    currency: pgaConfig.currency,
    pointsPerCurrency: getPointsPerCurrency(),
    playerId: toPlayerId(req.user.id),
  })
})

app.post('/api/game/register', requireUser, async (req, res) => {
  if (!isPgaConfigured()) return res.status(503).json({ error: 'PGA_NOT_CONFIGURED' })
  try {
    const data = await pga.registerPlayer(toPlayerId(req.user.id))
    if (data.code !== 'OK') return res.status(502).json({ error: data.code, traceId: data.traceId })
    return res.json({ balance: data.balance, currency: data.currency })
  } catch (error) {
    return sendPgaError(res, error)
  }
})

app.post('/api/game/launch', requireUser, async (req, res) => {
  if (!isPgaConfigured()) return res.status(503).json({ error: 'PGA_NOT_CONFIGURED' })
  const gameCode = String(req.body.gameCode || '').trim()
  if (!/^[A-Za-z0-9_.:-]{1,64}$/.test(gameCode)) return res.status(400).json({ error: '遊戲代碼無效。' })
  const device = /Mobi|Android|iPhone|iPad/i.test(String(req.headers['user-agent'] || '')) ? 'mobile' : 'desktop'
  try {
    const data = await pga.launch({
      playerId: toPlayerId(req.user.id),
      currency: pgaConfig.currency,
      gameCode,
      language: 'zh-tw',
      country: 'TW',
      playerIp: req.ip,
      device,
      displayName: req.user.display_name,
      demo: req.body.demo === true,
      isTest: req.user.role === 'admin',
    })
    if (data.code !== 'OK') {
      return res.status(data.code === 'PLAYER_BLOCKED' ? 403 : 502).json({
        error: data.code,
        message: data.message,
        traceId: data.traceId,
        retryable: data.retryable,
        maintenance: data.maintenance,
        releaseAt: data.releaseAt,
      })
    }
    return res.json({
      launchType: data.launchType,
      gameUrl: data.gameUrl,
      sdkConfig: data.sdkConfig,
      sessionId: data.sessionId,
    })
  } catch (error) {
    return sendPgaError(res, error)
  }
})

app.post('/api/game/wallet/deposit', requireUser, async (req, res) => {
  if (!isPgaConfigured()) return res.status(503).json({ error: 'PGA_NOT_CONFIGURED' })
  const points = Number(req.body.points)
  if (!Number.isSafeInteger(points) || points <= 0 || points > 10_000_000) {
    return res.status(400).json({ error: '轉入點數需為 1 至 10,000,000 的整數。' })
  }
  const orderId = makeGameOrderId('d', req.user.id, req.body.requestId)
  if (!orderId) return res.status(400).json({ error: 'requestId 格式無效（8-32 字元英數、-、_）。' })
  const existing = findTransfer(orderId)
  if (existing) {
    if (existing.user_id !== req.user.id) return res.status(409).json({ error: '訂單編號重複。' })
    return res.json({ order: toPublicTransfer(existing) })
  }

  const amount = pointsToAmount(points)
  try {
    db.transaction(() => {
      addPoints(req.user.id, -points, 'game_deposit', `轉入遊戲錢包 ${amount} ${pgaConfig.currency}`)
      db.prepare(`
        INSERT INTO pga_transfers (order_id, user_id, direction, points, amount, currency)
        VALUES (?, ?, 'DEPOSIT', ?, ?, ?)
      `).run(orderId, req.user.id, points, amount, pgaConfig.currency)
    })()
  } catch (error) {
    if (error.message === '點數不足，無法扣除。') return res.status(409).json({ error: error.message })
    throw error
  }

  try {
    const data = await pga.deposit({ orderId, playerId: toPlayerId(req.user.id), amount })
    if (data.code !== 'OK') {
      return res.status(502).json({
        error: data.code,
        traceId: data.traceId,
        order: toPublicTransfer(failDeposit(orderId, data.code, data)),
      })
    }
    return res.json({ order: toPublicTransfer(settleDeposit(orderId, data)) })
  } catch (error) {
    const reconciled = await reconcileTransfer(orderId)
    if (reconciled && reconciled.status !== 'PENDING') {
      return res.json({ order: toPublicTransfer(reconciled) })
    }
    return res.status(502).json({
      error: 'PGA_RESULT_UNKNOWN',
      message: error.message,
      retryable: true,
      order: toPublicTransfer(reconciled || findTransfer(orderId)),
    })
  }
})

app.post('/api/game/wallet/withdraw', requireUser, async (req, res) => {
  if (!isPgaConfigured()) return res.status(503).json({ error: 'PGA_NOT_CONFIGURED' })
  const all = req.body.all === true
  const amount = all ? null : parseAmount(req.body.amount)
  if (all === Boolean(amount)) return res.status(400).json({ error: '請擇一提供 amount 或 all。' })
  const orderId = makeGameOrderId('w', req.user.id, req.body.requestId)
  if (!orderId) return res.status(400).json({ error: 'requestId 格式無效（8-32 字元英數、-、_）。' })
  const existing = findTransfer(orderId)
  if (existing) {
    if (existing.user_id !== req.user.id) return res.status(409).json({ error: '訂單編號重複。' })
    return res.json({ order: toPublicTransfer(existing) })
  }

  db.prepare(`
    INSERT INTO pga_transfers (order_id, user_id, direction, points, amount, currency)
    VALUES (?, ?, 'WITHDRAW', 0, ?, ?)
  `).run(orderId, req.user.id, amount || '', pgaConfig.currency)

  try {
    const data = await pga.withdraw({ orderId, playerId: toPlayerId(req.user.id), amount, all })
    if (data.code !== 'OK') {
      const failed = failWithdraw(orderId, data.code, data)
      return res.status(data.code === 'INSUFFICIENT_FUNDS' ? 409 : 502).json({
        error: data.code,
        traceId: data.traceId,
        balance: data.balance,
        order: toPublicTransfer(failed),
      })
    }
    return res.json({ order: toPublicTransfer(settleWithdraw(orderId, data)) })
  } catch (error) {
    const reconciled = await reconcileTransfer(orderId)
    if (reconciled && reconciled.status !== 'PENDING') {
      return res.json({ order: toPublicTransfer(reconciled) })
    }
    return res.status(502).json({
      error: 'PGA_RESULT_UNKNOWN',
      message: error.message,
      retryable: true,
      order: toPublicTransfer(reconciled || findTransfer(orderId)),
    })
  }
})

app.get('/api/game/wallet', requireUser, async (req, res) => {
  if (!isPgaConfigured()) return res.status(503).json({ error: 'PGA_NOT_CONFIGURED' })
  const playerId = toPlayerId(req.user.id)
  try {
    let data = await pga.balance(playerId)
    if (data.code === 'PLAYER_NOT_FOUND') {
      await pga.registerPlayer(playerId)
      data = await pga.balance(playerId)
    }
    if (data.code !== 'OK') return res.status(502).json({ error: data.code, traceId: data.traceId })
    const current = db.prepare('SELECT points FROM users WHERE id = ?').get(req.user.id)
    return res.json({ points: current?.points ?? 0, currency: pgaConfig.currency, balances: data.balances })
  } catch (error) {
    return sendPgaError(res, error)
  }
})

app.get('/api/game/wallet/orders', requireUser, (req, res) => {
  const orders = db.prepare(`
    SELECT * FROM pga_transfers WHERE user_id = ? ORDER BY id DESC LIMIT 30
  `).all(req.user.id).map(toPublicTransfer)
  res.json({ orders })
})

app.get('/api/game/wallet/orders/:orderId', requireUser, async (req, res) => {
  const current = findTransfer(String(req.params.orderId || ''))
  if (!current || current.user_id !== req.user.id) {
    return res.status(404).json({ error: '找不到這筆遊戲錢包訂單。' })
  }
  const reconciled = await reconcileTransfer(current.order_id)
  return res.json({ order: toPublicTransfer(reconciled || current) })
})

app.post('/api/game/wallet/kick', requireUser, async (req, res) => {
  if (!isPgaConfigured()) return res.status(503).json({ error: 'PGA_NOT_CONFIGURED' })
  try {
    const data = await pga.kick(toPlayerId(req.user.id))
    if (data.code !== 'OK') {
      return res.status(data.code === 'PLAYER_NOT_FOUND' ? 404 : 502).json({ error: data.code, traceId: data.traceId })
    }
    return res.json({ terminatedSessions: data.terminatedSessions ?? 0 })
  } catch (error) {
    return sendPgaError(res, error)
  }
})

// ---- 後台管理 API ----
// ---- GASH POINT 線上金流（GPS）----
// 流程：建立訂單（ERQC 壓碼）→ 導向 order.aspx 選付款方式 → GPS 以 RETURN_URL／主動通知回傳結果
//       → 驗證 ERPC、CUID、AMOUNT 後入帳 → 交易成功單必須請款（settle.asmx）→ 10 分鐘批次查單對帳。
const gashMinAmount = 30
const gashMaxAmount = 20000

const gashOrderLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: '建立儲值訂單過於頻繁，請稍後再試。' },
})

const findGashOrder = (orderId) => db.prepare('SELECT * FROM gash_orders WHERE order_id = ?')
  .get(String(orderId || ''))

// COID 只使用英數字，避免對方系統對特殊字元的處理差異。
const makeGashOrderId = (userId) => {
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(2, 14)
  return `G${userId}N${stamp}${randomBytes(3).toString('hex').toUpperCase()}`
}

const gashOrderView = (row) => row && {
  orderId: row.order_id,
  amount: Number(row.amount),
  currency: row.currency,
  points: row.points,
  status: row.status,
  payStatus: row.pay_status,
  rcode: row.rcode,
  payRcode: row.pay_rcode,
  rrn: row.rrn,
  paid: row.paid,
  paidName: gashPaidLabel(row.paid),
  erpcVerified: row.erpc_verified === 1,
  settled: row.settled === 1,
  settleRcode: row.settle_rcode,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
}

function recordGashEvent(orderId, source, { status = '', rcode = '', detail = '', payload = '' } = {}) {
  db.prepare(`
    INSERT INTO gash_events (order_id, source, status, rcode, detail, payload)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(String(orderId || ''), source, status, rcode, detail, payload)
}

const gashFieldsFor = (trans) => ({
  pay_status: String(trans.PAY_STATUS || ''),
  rcode: String(trans.RCODE || ''),
  pay_rcode: String(trans.PAY_RCODE || ''),
  rrn: String(trans.RRN || ''),
  paid: String(trans.PAID || ''),
  tx_time: String(trans.TXTIME || ''),
})

function updateGashOrder(orderId, fields, payload = '') {
  const entries = Object.entries(fields)
  const assignments = entries.map(([key]) => `${key} = ?`).join(', ')
  db.prepare(`
    UPDATE gash_orders SET ${assignments}, last_payload = ?, updated_at = CURRENT_TIMESTAMP
    WHERE order_id = ?
  `).run(...entries.map(([, value]) => value), payload, orderId)
  return findGashOrder(orderId)
}

// 回傳電文的處理原則（說明書附件六）：
//   S：驗證 ERPC／CUID／AMOUNT 後入帳並請款；0、W：留待批次查單；F、T：失敗；C：成功後被調退，需人工處理。
function applyGashTrans(trans, { source = 'RETURN', payload = '' } = {}) {
  const order = findGashOrder(trans.COID)
  const rcode = String(trans.RCODE || '')
  const payStatus = String(trans.PAY_STATUS || '')
  const fields = gashFieldsFor(trans)

  if (!order) {
    recordGashEvent(trans.COID, source, { status: payStatus, rcode, detail: 'GPS 回傳查無此訂單', payload })
    return { outcome: 'UNKNOWN_ORDER', order: null }
  }

  // 金額／幣別／服務代碼任一不符一律不給點，避免被竄改的電文造成損失。
  const mismatch = (() => {
    if (trans.CID && trans.CID !== gashConfig.cid) return 'CID_MISMATCH'
    if (String(trans.CUID || '').toUpperCase() !== gashConfig.currency) return 'CURRENCY_MISMATCH'
    if (Number(trans.AMOUNT) !== Number(order.amount)) return 'AMOUNT_MISMATCH'
    return ''
  })()
  if (mismatch) {
    recordGashEvent(order.order_id, source, { status: payStatus, rcode, detail: mismatch, payload })
    // 已入帳的訂單不因後續不符的電文降級，只留下紀錄供人工比對。
    if (order.status === 'SUCCESS') return { outcome: 'IGNORED', order }
    const updated = updateGashOrder(order.order_id, { ...fields, status: 'REJECTED' }, payload)
    return { outcome: mismatch, order: updated }
  }

  const erpcVerified = verifyErpc({ trans })

  // 已入帳（且已完成 ERPC 驗證）的訂單只能被「已調退（C）」且驗證通過的電文改狀態。
  if (order.status === 'SUCCESS' && payStatus !== 'C') {
    recordGashEvent(order.order_id, source, { status: payStatus, rcode, detail: '已入帳訂單不處理後續回傳', payload })
    return { outcome: 'DUPLICATE', order }
  }

  if (payStatus === 'S' && rcode === '0000') {
    // 失敗單的 ERPC 可能不成立（附件五注意事項），成功單一律要求壓碼正確。
    if (!erpcVerified) {
      recordGashEvent(order.order_id, source, { status: payStatus, rcode, detail: 'ERPC 驗證失敗', payload })
      return { outcome: 'ERPC_INVALID', order }
    }
    if (order.status === 'SUCCESS') {
      recordGashEvent(order.order_id, source, { status: payStatus, rcode, detail: '重複回傳，已入帳不再給點', payload })
      return { outcome: 'DUPLICATE', order }
    }
    const applied = db.transaction(() => {
      const current = findGashOrder(order.order_id)
      if (!current || current.status === 'SUCCESS') return { order: current, bonus: null, upgraded: null }
      addPoints(current.user_id, current.points, 'gash_topup', `GASH 儲值 ${current.amount} ${current.currency}`)
      // 儲值成功後立即套用後台設定的儲值彩金與 VIP 自動升級。
      const bonus = applyDepositBonus(current.user_id, current)
      const updated = updateGashOrder(current.order_id, {
        ...fields,
        status: 'SUCCESS',
        erpc_verified: 1,
        credit_status: 'CREDITED',
      }, payload)
      // 先更新訂單狀態，VIP 計算才會把這筆儲值（首儲／當月累積）算進去。
      const upgraded = applyVipAutoUpgrade(current.user_id)
      return { order: updated, bonus, upgraded }
    })()
    recordGashEvent(order.order_id, source, {
      status: payStatus,
      rcode,
      detail: [
        `入帳 ${order.points} 點（ERPC 驗證通過）`,
        applied.bonus?.pointsAwarded ? `儲值彩金 +${applied.bonus.pointsAwarded} 點` : '',
        applied.upgraded?.vipUpgraded ? `VIP 升 ${applied.upgraded.vipLabel}` : '',
      ].filter(Boolean).join('；'),
      payload,
    })
    return { outcome: 'SUCCESS', order: applied.order }
  }

  if (payStatus === 'C') {
    // 已調退：由成功轉為調退，點數需人工確認後處理，這裡只鎖定狀態避免重複給點。
    if (order.status === 'SUCCESS' && !erpcVerified) {
      recordGashEvent(order.order_id, source, { status: payStatus, rcode, detail: '調退電文 ERPC 驗證失敗', payload })
      return { outcome: 'ERPC_INVALID', order }
    }
    const updated = updateGashOrder(order.order_id, { ...fields, status: 'CHARGEBACK' }, payload)
    recordGashEvent(order.order_id, source, { status: payStatus, rcode, detail: '已調退，請人工確認點數', payload })
    return { outcome: 'CHARGEBACK', order: updated }
  }

  if (['0', 'W'].includes(payStatus) || ['9004', '9998', '9999', '2001'].includes(rcode)) {
    const updated = updateGashOrder(order.order_id, { ...fields, status: 'PENDING' }, payload)
    recordGashEvent(order.order_id, source, { status: payStatus, rcode, detail: '未確認，待批次查單', payload })
    return { outcome: 'PENDING', order: updated }
  }

  const updated = updateGashOrder(order.order_id, { ...fields, status: 'FAILED' }, payload)
  recordGashEvent(order.order_id, source, { status: payStatus, rcode, detail: '交易失敗', payload })
  return { outcome: 'FAILED', order: updated }
}

async function settleGashOrderNow(orderId) {
  const order = findGashOrder(orderId)
  if (!order) return { ok: false, reason: 'NOT_FOUND' }
  if (order.status !== 'SUCCESS') return { ok: false, reason: 'ORDER_NOT_SUCCESS' }
  try {
    const { trans, xml } = await settleGashOrder({
      coid: order.order_id,
      amount: order.amount,
      paid: order.paid || gashConfig.defaultPaid,
    })
    const rcode = String(trans.RCODE || '')
    const ok = rcode === '0000'
    updateGashOrder(order.order_id, { settled: ok ? 1 : 0, settle_rcode: rcode }, xml)
    recordGashEvent(order.order_id, 'SETTLE', {
      status: String(trans.PAY_STATUS || ''),
      rcode,
      detail: ok ? '請款成功' : '請款未完成，將由批次重試',
      payload: xml,
    })
    return { ok, rcode, trans }
  } catch (error) {
    recordGashEvent(order.order_id, 'SETTLE', {
      rcode: error instanceof GashError ? error.rcode : '',
      detail: `請款失敗：${error?.message || error}`,
    })
    return { ok: false, reason: error?.code || 'SETTLE_ERROR' }
  }
}

async function queryGashOrderNow(orderId, { source = 'QUERY' } = {}) {
  const order = findGashOrder(orderId)
  if (!order) return { ok: false, reason: 'NOT_FOUND' }
  try {
    const { trans, xml } = await queryGashOrder({ coid: order.order_id, amount: order.amount })
    db.prepare(`
      UPDATE gash_orders SET query_count = query_count + 1, last_query_at = CURRENT_TIMESTAMP
      WHERE order_id = ?
    `).run(order.order_id)
    const applied = applyGashTrans(trans, { source, payload: xml })
    if (applied.outcome === 'SUCCESS') void settleGashOrderNow(applied.order.order_id)
    return { ok: true, outcome: applied.outcome, order: applied.order }
  } catch (error) {
    recordGashEvent(order.order_id, source, {
      rcode: error instanceof GashError ? error.rcode : '',
      detail: `查單失敗：${error?.message || error}`,
    })
    return { ok: false, reason: error?.code || 'QUERY_ERROR' }
  }
}

const toSqlUtc = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ')

// 10 分鐘批次（說明書 2.3、介接注意事項 8）：
//   1. 查詢 3 分鐘前～2 小時內仍為 PENDING 的訂單。
//   2. 交易成功但尚未請款（或請款失敗）的訂單重新請款。
async function runGashReconcile() {
  if (!isGashConfigured()) return { skipped: true, queried: 0, settled: 0 }
  const now = Date.now()
  const pending = db.prepare(`
    SELECT order_id FROM gash_orders
    WHERE status = 'PENDING' AND created_at >= ? AND created_at <= ?
    ORDER BY id ASC LIMIT 50
  `).all(toSqlUtc(now - gashConfig.reconcileWindowMs), toSqlUtc(now - gashConfig.reconcileMinimumAgeMs))
  const unsettled = db.prepare(`
    SELECT order_id FROM gash_orders
    WHERE status = 'SUCCESS' AND settled = 0 AND updated_at >= ?
    ORDER BY id ASC LIMIT 50
  `).all(toSqlUtc(now - gashConfig.reconcileWindowMs))

  for (const row of pending) await queryGashOrderNow(row.order_id, { source: 'BATCH_QUERY' })
  for (const row of unsettled) await settleGashOrderNow(row.order_id)
  return { skipped: false, queried: pending.length, settled: unsettled.length }
}

const gashResultHtml = ({ ok, title, message, redirectTo }) => [
  '<!DOCTYPE html>',
  '<html lang="zh-Hant"><head><meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width,initial-scale=1">',
  `<title>${title}</title>`,
  redirectTo ? `<meta http-equiv="refresh" content="2;url=${redirectTo}">` : '',
  '<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0d0f14;color:#f5f3ff;font-family:system-ui,-apple-system,"Noto Sans TC",sans-serif}',
  '.card{max-width:360px;padding:32px 28px;border-radius:18px;background:#171a22;text-align:center;box-shadow:0 18px 48px rgba(0,0,0,.45)}',
  `.dot{font-size:40px;line-height:1} h1{font-size:20px;margin:14px 0 8px} p{color:#a9b1c7;font-size:14px;line-height:1.6;margin:0}`,
  'a{display:inline-block;margin-top:18px;color:#ffd166}',
  '</style></head><body><div class="card">',
  `<div class="dot">${ok ? '✅' : '⚠️'}</div>`,
  `<h1>${title}</h1><p>${message}</p>`,
  redirectTo ? `<a href="${redirectTo}">回到金探吉錢包</a>` : '',
  '</div></body></html>',
].join('')

function respondGashResultPage(res, applied, { redirectBase } = {}) {
  const ok = applied.outcome === 'SUCCESS'
  const messages = {
    SUCCESS: '儲值已成功入帳，正在返回錢包。',
    PENDING: '付款結果尚未確認，系統會在 10 分鐘內自動查單，請稍後回錢包確認。',
    DUPLICATE: '此筆訂單先前已完成入帳，不重複給點。',
    FAILED: '付款未完成或已取消，請重新選擇儲值方式。',
    CHARGEBACK: '此筆交易已調退，請聯繫客服協助處理。',
    UNKNOWN_ORDER: '查無此筆訂單，請聯繫客服。',
    ERPC_INVALID: '交易驗證碼檢核失敗，請聯繫客服。',
    IGNORED: '此筆訂單已處理完成，無需重複付款。',
    CID_MISMATCH: '交易參數不符（服務代碼），請聯繫客服。',
    CURRENCY_MISMATCH: '交易參數不符（幣別），請聯繫客服。',
    AMOUNT_MISMATCH: '交易參數不符（金額），請聯繫客服。',
  }
  const redirectTo = redirectBase
    ? `${redirectBase}/?view=wallet&gash=${ok ? 'ok' : 'fail'}&order=${encodeURIComponent(applied.order?.order_id || '')}`
    : ''
  return res
    .status(200)
    .type('html')
    .send(gashResultHtml({
      ok,
      title: ok ? '儲值成功' : '交易結果',
      message: messages[applied.outcome] || '交易結果處理中，請稍後回到錢包確認。',
      redirectTo,
    }))
}

function handleGashResult(req, res, source) {
  const decoded = req.body?.data ? decodeTrans(req.body.data) : null
  if (!decoded) {
    console.warn(`GASH ${source} 收到無法解析的電文（${req.ip}）`)
    return res.status(200).type('text/plain').send('INVALID DATA')
  }
  const applied = applyGashTrans(decoded.trans, { source, payload: decoded.xml })
  if (applied.outcome === 'SUCCESS') void settleGashOrderNow(applied.order.order_id)
  return respondGashResultPage(res, applied, { redirectBase: gashConfig.returnRedirect })
}

// 主動通知（說明書 3.3）：固定回覆「@RRN|@PAY_STATUS」，S 代表已接收，樂點才會停止重送。
function respondGashNotify(req, res, decoded) {
  const applied = applyGashTrans(decoded.trans, { source: 'NOTIFY', payload: decoded.xml })
  if (applied.order) {
    db.prepare('UPDATE gash_orders SET notify_count = notify_count + 1 WHERE order_id = ?')
      .run(applied.order.order_id)
    if (applied.outcome === 'SUCCESS' && applied.order.settled === 0) void settleGashOrderNow(applied.order.order_id)
  }
  return res.type('text/plain').send(`${decoded.trans.RRN || ''}|S`)
}

app.get('/api/payment/gash/config', (_req, res) => {
  res.json({
    configured: isGashConfigured(),
    environment: gashConfig.environment,
    currency: gashConfig.currency,
    pointsPerTwd: getPointsPerTwd(),
    minAmount: gashMinAmount,
    maxAmount: gashMaxAmount,
  })
})

app.post('/api/payment/gash/orders', requireUser, gashOrderLimiter, (req, res) => {
  if (!isGashConfigured()) return res.status(503).json({ error: 'GASH 儲值尚未開通，請聯繫客服。' })
  const amount = Number(req.body.amount)
  if (!Number.isInteger(amount) || amount < gashMinAmount || amount > gashMaxAmount) {
    return res.status(400).json({ error: `儲值金額需為 ${gashMinAmount} 至 ${gashMaxAmount} 的整數（TWD）。` })
  }
  const points = amountToGashPoints(amount)
  if (!points) return res.status(400).json({ error: '點數換算設定異常，請聯繫客服。' })

  const orderId = makeGashOrderId(req.user.id)
  db.prepare(`
    INSERT INTO gash_orders (order_id, user_id, amount, currency, points, user_acctid)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(orderId, req.user.id, String(amount), gashConfig.currency, points, toPlayerId(req.user.id))
  recordGashEvent(orderId, 'CREATE', { detail: `${amount} ${gashConfig.currency} → ${points} 點` })
  return res.status(201).json({
    order: gashOrderView(findGashOrder(orderId)),
    checkoutUrl: `/api/payment/gash/checkout/${orderId}`,
  })
})

// 交易請求必須由消費者的瀏覽器以 POST 送出（order.aspx 會接手顯示付款方式頁），
// 因此這裡回傳一張自動送出的表單，電文本身仍由伺服器產生並留存。
app.get('/api/payment/gash/checkout/:orderId', requireUser, (req, res) => {
  if (!isGashConfigured()) return res.status(503).type('text/plain').send('GASH_NOT_CONFIGURED')
  const order = findGashOrder(req.params.orderId)
  if (!order || order.user_id !== req.user.id) return res.status(404).type('text/plain').send('ORDER_NOT_FOUND')
  if (order.status === 'SUCCESS') return res.redirect(302, `${gashConfig.returnRedirect || ''}/?view=wallet&gash=ok`)

  const returnUrl = gashConfig.returnUrl
    || `${req.protocol}://${req.get('host')}/api/payment/gash/return`
  let request
  try {
    request = buildOrderRequest({
      coid: order.order_id,
      amount: order.amount,
      userAcctId: order.user_acctid || toPlayerId(order.user_id),
      productName: `金探吉點數 ${order.points} 點`,
      memo: `訂單 ${order.order_id}`,
      returnUrl,
    })
  } catch (error) {
    console.error('GASH order request build failed:', error)
    return res.status(503).type('text/plain').send('GASH_NOT_CONFIGURED')
  }
  db.prepare('UPDATE gash_orders SET request_payload = ?, updated_at = CURRENT_TIMESTAMP WHERE order_id = ?')
    .run(request.xml, order.order_id)
  recordGashEvent(order.order_id, 'REDIRECT', { detail: `導向 GPS（${gashConfig.environment}）`, payload: request.xml })

  return res.status(200).type('html').send([
    '<!DOCTYPE html>',
    '<html lang="zh-Hant"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<title>前往 GASH POINT 付款</title>',
    '<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0d0f14;color:#f5f3ff;font-family:system-ui,-apple-system,"Noto Sans TC",sans-serif}',
    '.card{max-width:340px;padding:30px 26px;border-radius:18px;background:#171a22;text-align:center}',
    'button{margin-top:16px;padding:12px 22px;border-radius:999px;border:0;background:#ffd166;color:#1b1b1b;font-size:15px;font-weight:700;cursor:pointer}',
    'p{color:#a9b1c7;font-size:14px;margin:10px 0 0}</style></head><body>',
    '<div class="card"><h1 style="font-size:18px;margin:0">前往 GASH POINT 付款</h1>',
    '<p>正在為您導向付款頁面，若未自動跳轉請按下方按鈕。</p>',
    `<form id="gashForm" method="post" action="${gashConfig.orderUrl}">`,
    `<input type="hidden" name="data" value="${request.data}">`,
    '<button type="submit">前往付款</button></form></div>',
    '<script>document.getElementById("gashForm").submit()</script>',
    '</body></html>',
  ].join(''))
})

// RETURN_URL：GPS 以 POST 傳回 BASE64(TRANS)（說明書 3.2.2）。
app.post('/api/payment/gash/return', (req, res) => handleGashResult(req, res, 'RETURN'))
// 主動通知（選用）：需向樂點申請並登記 URL／IP，未申請也不影響 RETURN_URL 流程。
app.post('/api/payment/gash/notify', (req, res) => {
  const decoded = req.body?.data ? decodeTrans(req.body.data) : null
  if (!decoded) return res.status(400).type('text/plain').send('INVALID DATA')
  return respondGashNotify(req, res, decoded)
})

app.get('/api/payment/gash/orders/:orderId', requireUser, async (req, res) => {
  const order = findGashOrder(req.params.orderId)
  if (!order || order.user_id !== req.user.id) return res.status(404).json({ error: '找不到這筆訂單。' })
  // 使用者回到錢包時，若仍為未確認狀態就主動查一次，避免等到 10 分鐘批次。
  if (order.status === 'PENDING' && isGashConfigured()) {
    await queryGashOrderNow(order.order_id, { source: 'USER_QUERY' })
  }
  return res.json({ order: gashOrderView(findGashOrder(req.params.orderId)) })
})

if (isGashConfigured()) {
  const timer = setInterval(() => {
    runGashReconcile().catch((error) => console.error('GASH reconcile failed:', error))
  }, gashConfig.reconcileIntervalMs)
  timer.unref?.()
}

// ---- 聊天頻道（前台） ----
app.get('/api/chat/messages', requireUser, (req, res) => {
  dispatchDueChatBroadcasts()
  const limit = Math.min(100, Math.max(20, Number(req.query.limit) || 60))
  const rows = db.prepare(`
    SELECT chat_messages.id, chat_messages.user_id, chat_messages.kind, chat_messages.content,
           chat_messages.is_deleted, chat_messages.created_at,
           users.display_name, users.vip_level
    FROM chat_messages LEFT JOIN users ON users.id = chat_messages.user_id
    WHERE chat_messages.is_deleted = 0
    ORDER BY chat_messages.id DESC LIMIT ?
  `).all(limit).reverse()
  const fresh = db.prepare('SELECT chat_muted_until, chat_mute_reason FROM users WHERE id = ?').get(req.user.id)
  const muted = chatMuteActive(fresh)
  res.json({
    messages: rows.map(chatMessageView),
    chat: {
      enabled: chatEnabled(),
      mutedUntil: muted ? fresh.chat_muted_until : '',
      mutedReason: muted ? fresh.chat_mute_reason || '' : '',
    },
  })
})

app.post('/api/chat/messages', requireUser, (req, res) => {
  if (!chatEnabled()) return res.status(403).json({ error: '聊天頻道目前未開放。' })
  const content = text(req.body.content, 200)
  if (!content) return res.status(400).json({ error: '請輸入訊息內容（1 至 200 字元）。' })
  const fresh = db.prepare('SELECT chat_muted_until, chat_mute_reason FROM users WHERE id = ?').get(req.user.id)
  if (chatMuteActive(fresh)) {
    return res.status(403).json({
      error: `您已被禁言，暫時無法在聊天頻道發言${fresh.chat_mute_reason ? `（${fresh.chat_mute_reason}）` : ''}。`,
      mutedUntil: fresh.chat_muted_until,
    })
  }
  const recent = db.prepare(`
    SELECT 1 FROM chat_messages
    WHERE user_id = ? AND kind = 'user' AND julianday('now') - julianday(created_at) < (3.0 / 86400)
    LIMIT 1
  `).get(req.user.id)
  if (recent) return res.status(429).json({ error: '發送太頻繁，請稍後再試。' })
  const result = db.prepare("INSERT INTO chat_messages (user_id, kind, content) VALUES (?, 'user', ?)")
    .run(req.user.id, content)
  const row = db.prepare(`
    SELECT chat_messages.id, chat_messages.user_id, chat_messages.kind, chat_messages.content,
           chat_messages.is_deleted, chat_messages.created_at,
           users.display_name, users.vip_level
    FROM chat_messages LEFT JOIN users ON users.id = chat_messages.user_id
    WHERE chat_messages.id = ?
  `).get(result.lastInsertRowid)
  res.status(201).json({ message: chatMessageView(row) })
})

app.use('/api/admin', requireUser, requireAdmin)

app.get('/api/admin/overview', (_req, res) => {
  const totals = db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM users WHERE role = 'member') AS members,
      (SELECT COUNT(*) FROM users WHERE role = 'member' AND date(created_at) = date('now')) AS membersToday,
      (SELECT COALESCE(SUM(points), 0) FROM users) AS pointsInCirculation,
      (SELECT COUNT(*) FROM games) AS games,
      (SELECT COUNT(*) FROM games WHERE is_enabled = 1) AS gamesEnabled,
      (SELECT COUNT(*) FROM referrals WHERE reward_status = 'policy_pending') AS pendingReferrals,
      (SELECT COUNT(*) FROM sessions WHERE julianday(expires_at) > julianday('now')) AS activeSessions,
      (SELECT COALESCE(SUM(amount), 0) FROM wallet_ledger
        WHERE entry_type = 'test_topup' AND date(created_at) = date('now')) AS topupsToday
  `).get()
  const recentLogs = db.prepare(`
    SELECT id, actor_email AS actorEmail, action, target_type AS targetType,
           target_id AS targetId, detail, created_at AS createdAt
    FROM admin_audit_logs ORDER BY id DESC LIMIT 8
  `).all()
  res.json({ totals, recentLogs, settings: settingsMap() })
})

app.get('/api/admin/games', (_req, res) => {
  const games = db.prepare(`
    SELECT id, name, category, provider, artwork, description, launch_url, is_enabled, sort_order,
           created_at AS createdAt
    FROM games ORDER BY sort_order ASC, id DESC
  `).all()
  res.json({
    games: games.map((game) => ({
      ...gameRow(game),
      enabled: game.is_enabled === 1,
      createdAt: game.createdAt,
    })),
    categories,
  })
})

app.post('/api/admin/games', (req, res) => {
  const name = text(req.body.name, 80)
  const category = text(req.body.category, 20)
  const provider = text(req.body.provider, 80)
  const artwork = text(req.body.artwork, 300)
  const launchUrl = text(req.body.launchUrl, 500)
  const description = text(req.body.description, 400)
  if (name.length < 2) return res.status(400).json({ error: '遊戲名稱需為 2 至 80 個字元。' })
  if (!categories.includes(category)) return res.status(400).json({ error: '請選擇有效的遊戲分類。' })
  const result = db.prepare(`
    INSERT INTO games (name, category, provider, artwork, description, launch_url, is_enabled)
    VALUES (?, ?, ?, ?, ?, ?, 0)
  `).run(name, category, provider, artwork, description, launchUrl)
  writeAudit(req.user, 'game.create', 'game', result.lastInsertRowid, `${name}（${category}）`)
  res.status(201).json({ id: result.lastInsertRowid })
})
app.post('/api/admin/games/sync', async (req, res) => {
  try {
    const count = await syncGameCatalog()
    writeAudit(req.user, 'game.sync', 'catalog', '', `PGA 目錄 ${count} 款`)
    return res.json({ count })
  } catch (error) {
    return sendPgaError(res, error)
  }
})

app.patch('/api/admin/games/:id', (req, res) => {
  const id = parseId(req.params.id)
  if (!id) return res.status(400).json({ error: '遊戲編號無效。' })
  const fields = []
  const values = []
  if (req.body.enabled !== undefined) {
    if (typeof req.body.enabled !== 'boolean') return res.status(400).json({ error: '請提供啟用狀態。' })
    fields.push('is_enabled = ?')
    values.push(req.body.enabled ? 1 : 0)
  }
  if (req.body.name !== undefined) {
    const name = text(req.body.name, 80)
    if (name.length < 2) return res.status(400).json({ error: '遊戲名稱需為 2 至 80 個字元。' })
    fields.push('name = ?')
    values.push(name)
  }
  if (req.body.category !== undefined) {
    if (!categories.includes(req.body.category)) return res.status(400).json({ error: '請選擇有效的遊戲分類。' })
    fields.push('category = ?')
    values.push(req.body.category)
  }
  if (req.body.provider !== undefined) {
    fields.push('provider = ?')
    values.push(text(req.body.provider, 80))
  }
  if (req.body.artwork !== undefined) {
    fields.push('artwork = ?')
    values.push(text(req.body.artwork, 300))
  }
  if (req.body.launchUrl !== undefined) {
    fields.push('launch_url = ?')
    values.push(text(req.body.launchUrl, 500))
  }
  if (req.body.description !== undefined) {
    fields.push('description = ?')
    values.push(text(req.body.description, 400))
  }
  if (req.body.sortOrder !== undefined) {
    const sortOrder = Number(req.body.sortOrder)
    if (!Number.isSafeInteger(sortOrder)) return res.status(400).json({ error: '排序需為整數。' })
    fields.push('sort_order = ?')
    values.push(sortOrder)
  }
  if (!fields.length) return res.status(400).json({ error: '沒有可更新的欄位。' })
  const result = db.prepare(`UPDATE games SET ${fields.join(', ')} WHERE id = ?`).run(...values, id)
  if (result.changes === 0) return res.status(404).json({ error: '找不到這款遊戲。' })
  const game = db.prepare('SELECT name FROM games WHERE id = ?').get(id)
  writeAudit(req.user, 'game.update', 'game', id, `${game.name}: ${fields.map((field) => field.split(' = ')[0]).join(', ')}`)
  res.json({ success: true })
})

app.delete('/api/admin/games/:id', (req, res) => {
  const id = parseId(req.params.id)
  if (!id) return res.status(400).json({ error: '遊戲編號無效。' })
  const game = db.prepare('SELECT name FROM games WHERE id = ?').get(id)
  if (!game) return res.status(404).json({ error: '找不到這款遊戲。' })
  db.prepare('DELETE FROM games WHERE id = ?').run(id)
  writeAudit(req.user, 'game.delete', 'game', id, game.name)
  res.json({ success: true })
})

app.get('/api/admin/members', (req, res) => {
  const keyword = text(req.query.q, 60).toLowerCase()
  const page = Math.max(1, Number(req.query.page) || 1)
  const limit = Math.min(100, Math.max(10, Number(req.query.limit) || 30))
  const rows = db.prepare(`
    SELECT id, email, display_name, points, referral_code, is_active, account_status, phone,
           vip_level, phone_bonus_claimed_at, chat_muted_until, created_at
    FROM users WHERE role = 'member' ORDER BY id DESC
  `).all().filter((member) => (
    !keyword || `${member.email} ${member.display_name} ${member.phone || ''}`.toLowerCase().includes(keyword)
  ))
  const members = rows.slice((page - 1) * limit, page * limit).map((member) => ({
    id: member.id,
    email: member.email,
    displayName: member.display_name,
    points: member.points,
    referralCode: member.referral_code,
    isActive: member.is_active !== 0,
    accountStatus: member.account_status || (member.is_active !== 0 ? 'active' : 'suspended'),
    chatMuted: chatMuteActive({ chat_muted_until: member.chat_muted_until }),
    chatMutedUntil: chatMuteActive({ chat_muted_until: member.chat_muted_until }) ? member.chat_muted_until : '',
    phoneMasked: maskPhone(member.phone),
    vipLevel: Number(member.vip_level) || 1,
    vipLabel: vipLevelLabel(member.vip_level),
    phoneBindRewarded: Boolean(member.phone_bonus_claimed_at),
    createdAt: member.created_at,
  }))
  res.json({ members, total: rows.length, page, limit })
})

app.get('/api/admin/members/:id', (req, res) => {
  const id = parseId(req.params.id)
  if (!id) return res.status(400).json({ error: '會員編號無效。' })
  const member = db.prepare(`
    SELECT id, email, display_name, points, referral_code, is_active, account_status, phone,
           vip_level, phone_bonus_claimed_at, chat_muted_until, chat_mute_reason, created_at
    FROM users WHERE id = ? AND role = 'member'
  `).get(id)
  if (!member) return res.status(404).json({ error: '找不到這位會員。' })
  const ledger = db.prepare(`
    SELECT id, entry_type AS type, amount, balance_after AS balanceAfter,
           description, created_at AS createdAt
    FROM wallet_ledger WHERE user_id = ? ORDER BY id DESC LIMIT 50
  `).all(id)
  const referralStats = db.prepare(`
    SELECT COUNT(*) AS invited FROM referrals WHERE referrer_id = ?
  `).get(id)
  const muted = chatMuteActive(member)
  res.json({
    member: {
      id: member.id,
      email: member.email,
      displayName: member.display_name,
      points: member.points,
      referralCode: member.referral_code,
      isActive: member.is_active !== 0,
      accountStatus: member.account_status || (member.is_active !== 0 ? 'active' : 'suspended'),
      chatMuted: muted,
      chatMutedUntil: muted ? member.chat_muted_until : '',
      chatMuteReason: muted ? member.chat_mute_reason || '' : '',
      phoneMasked: maskPhone(member.phone),
      phoneBound: Boolean(member.phone),
      vipLevel: Number(member.vip_level) || 1,
      vipLabel: vipLevelLabel(member.vip_level),
      phoneBindRewarded: Boolean(member.phone_bonus_claimed_at),
      phoneBindRewardedAt: member.phone_bonus_claimed_at,
      createdAt: member.created_at,
      invitedCount: referralStats.invited,
    },
    ledger,
  })
})

// 會員資料設定：暱稱、帳號狀態（active 正常／suspended 停權／closed 關閉帳號）。
// 也兼容舊版 { isActive }：true → active、false → suspended。
const memberStatuses = ['active', 'suspended', 'closed']
const memberStatusLabels = { active: '正常', suspended: '已停權', closed: '已關閉' }
app.patch('/api/admin/members/:id', (req, res) => {
  const id = parseId(req.params.id)
  if (!id) return res.status(400).json({ error: '會員編號無效。' })
  const member = db.prepare("SELECT display_name, account_status FROM users WHERE id = ? AND role = 'member'").get(id)
  if (!member) return res.status(404).json({ error: '找不到這位會員。' })

  const fields = []
  const values = []
  if (req.body.displayName !== undefined) {
    const displayName = text(req.body.displayName, 40)
    if (displayName.length < 2) return res.status(400).json({ error: '暱稱需為 2 至 40 個字元。' })
    fields.push('display_name = ?')
    values.push(displayName)
  }
  let nextStatus = null
  if (req.body.status !== undefined) {
    const status = String(req.body.status)
    if (!memberStatuses.includes(status)) return res.status(400).json({ error: '帳號狀態需為 active／suspended／closed。' })
    nextStatus = status
  } else if (req.body.isActive !== undefined) {
    if (typeof req.body.isActive !== 'boolean') return res.status(400).json({ error: '請提供帳號狀態。' })
    nextStatus = req.body.isActive ? 'active' : 'suspended'
  }
  if (nextStatus) {
    fields.push('account_status = ?', 'is_active = ?')
    values.push(nextStatus, nextStatus === 'active' ? 1 : 0)
  }
  if (!fields.length) return res.status(400).json({ error: '沒有可更新的會員資料。' })

  db.prepare(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`).run(...values, id)
  // 停權或關閉帳號時立即登出該會員。
  if (nextStatus && nextStatus !== 'active') db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id)
  if (nextStatus) {
    const before = member.account_status || 'active'
    writeAudit(req.user, 'member.status', 'member', id,
      `${member.display_name}：${memberStatusLabels[before] || before} → ${memberStatusLabels[nextStatus]}`)
  } else {
    writeAudit(req.user, 'member.update', 'member', id, member.display_name)
  }
  const latest = db.prepare('SELECT display_name, account_status, is_active FROM users WHERE id = ?').get(id)
  res.json({
    success: true,
    displayName: latest.display_name,
    status: latest.account_status,
    isActive: latest.is_active !== 0,
  })
})

// 後台直接派彩金：以獨立帳本類型 admin_bonus 入帳，方便與一般點數異動分辨。
app.post('/api/admin/members/:id/bonus', (req, res) => {
  const userId = parseId(req.params.id)
  if (!userId) return res.status(400).json({ error: '會員編號無效。' })
  const points = Number(req.body.points)
  if (!Number.isSafeInteger(points) || points <= 0 || points > 10_000_000) {
    return res.status(400).json({ error: '彩金點數需為 1 至 10,000,000 的整數。' })
  }
  const reason = text(req.body.description, 120) || '會員彩金'
  if (reason.length < 2) return res.status(400).json({ error: '請填寫彩金原因（2 至 120 個字元）。' })
  const member = db.prepare("SELECT display_name FROM users WHERE id = ? AND role = 'member'").get(userId)
  if (!member) return res.status(404).json({ error: '找不到這位會員。' })
  try {
    const balance = addPoints(userId, points, 'admin_bonus', `彩金：${reason}`)
    writeAudit(req.user, 'member.bonus', 'member', userId, `${member.display_name}：+${points} 點（${reason}）`)
    return res.json({ balance, points })
  } catch (error) {
    if (error.message === '找不到會員。') return res.status(404).json({ error: error.message })
    console.error('Bonus grant failed:', error)
    return res.status(500).json({ error: '派彩金失敗。' })
  }
})

// 聊天禁言：minutes = 0 為解除禁言，最多 43,200 分鐘（ 30 天）。
app.patch('/api/admin/members/:id/chat-mute', (req, res) => {
  const id = parseId(req.params.id)
  if (!id) return res.status(400).json({ error: '會員編號無效。' })
  const minutes = Number(req.body.minutes)
  if (!Number.isSafeInteger(minutes) || minutes < 0 || minutes > 43_200) {
    return res.status(400).json({ error: '禁言時間需為 0 至 43,200 分鐘（0 表示解除禁言）。' })
  }
  const reason = text(req.body.reason, 120)
  const member = db.prepare("SELECT display_name FROM users WHERE id = ? AND role = 'member'").get(id)
  if (!member) return res.status(404).json({ error: '找不到這位會員。' })
  if (minutes === 0) {
    db.prepare("UPDATE users SET chat_muted_until = NULL, chat_mute_reason = '' WHERE id = ?").run(id)
  } else {
    db.prepare(`
      UPDATE users SET chat_muted_until = datetime('now', ?), chat_mute_reason = ? WHERE id = ?
    `).run(`+${minutes} minutes`, reason || '違反聊天頻道規範', id)
  }
  const latest = db.prepare('SELECT chat_muted_until, chat_mute_reason FROM users WHERE id = ?').get(id)
  writeAudit(
    req.user,
    minutes > 0 ? 'member.chat_mute' : 'member.chat_unmute',
    'member',
    id,
    minutes > 0
      ? `${member.display_name}：禁言 ${minutes} 分鐘${reason ? `（${reason}）` : ''}`
      : `${member.display_name}：解除禁言`,
  )
  res.json({
    success: true,
    mutedUntil: chatMuteActive(latest) ? latest.chat_muted_until : '',
    reason: latest.chat_mute_reason || '',
  })
})

// 簡訊登入需要先綁定手機，由客服／管理員在會員明細設定（空字串代表解除綁定）。
app.patch('/api/admin/members/:id/phone', (req, res) => {
  const id = parseId(req.params.id)
  if (!id) return res.status(400).json({ error: '會員編號無效。' })
  const raw = String(req.body.phone ?? '').trim()
  const phone = raw ? normalizePhone(raw) : ''
  if (raw && !phone) return res.status(400).json({ error: '手機號碼格式不正確（例如 0912345678）。' })

  const member = db.prepare("SELECT display_name, phone, vip_level FROM users WHERE id = ? AND role = 'member'").get(id)
  if (!member) return res.status(404).json({ error: '找不到這位會員。' })
  if (phone) {
    const taken = db.prepare('SELECT id FROM users WHERE phone = ? AND id != ?').get(phone, id)
    if (taken) return res.status(409).json({ error: '此手機號碼已綁定其他會員。' })
  }

  const isNewBind = Boolean(phone) && member.phone !== phone
  const reward = db.transaction(() => {
    db.prepare('UPDATE users SET phone = ? WHERE id = ?').run(phone || null, id)
    // 客服協助綁定時，同樣套用後台設定的自動派點與 VIP 升級。
    return isNewBind ? grantPhoneBindRewards(id) : null
  })()
  writeAudit(
    req.user,
    phone ? 'member.bind_phone' : 'member.unbind_phone',
    'member',
    id,
    phone
      ? `${phone}${reward?.pointsAwarded ? `｜+${reward.pointsAwarded} 點` : ''}${reward?.vipUpgraded ? `｜升 ${reward.vipLabel}` : ''}`
      : '(解除綁定)',
  )
  const latest = db.prepare('SELECT vip_level FROM users WHERE id = ?').get(id)
  return res.json({
    success: true,
    phoneMasked: maskPhone(phone),
    phoneBound: Boolean(phone),
    vipLevel: Number(latest.vip_level) || Number(member.vip_level) || 1,
    vipLabel: vipLevelLabel(latest.vip_level ?? member.vip_level),
    reward,
  })
})

// 後台手動調整會員 VIP 等級（1~6，6 為 VVIP），供客服依活動或客訴補償設定。
app.patch('/api/admin/members/:id/vip', (req, res) => {
  const id = parseId(req.params.id)
  if (!id) return res.status(400).json({ error: '會員編號無效。' })
  const level = Number(req.body.vipLevel)
  if (!Number.isSafeInteger(level) || level < 1 || level > 6) {
    return res.status(400).json({ error: 'VIP 等級需為 1 至 6 的整數。' })
  }
  const member = db.prepare("SELECT display_name, vip_level FROM users WHERE id = ? AND role = 'member'").get(id)
  if (!member) return res.status(404).json({ error: '找不到這位會員。' })
  db.prepare('UPDATE users SET vip_level = ? WHERE id = ?').run(level, id)
  writeAudit(
    req.user,
    'member.vip_level',
    'member',
    id,
    `${member.display_name}：${vipLevelLabel(member.vip_level)} → ${vipLevelLabel(level)}`,
  )
  res.json({ success: true, vipLevel: level, vipLabel: vipLevelLabel(level) })
})

// 重設手機綁定獎勵狀態（清除已領取註記），讓該會員下次綁定時可再領一次自動派點。
app.post('/api/admin/members/:id/phone-bonus/reset', (req, res) => {
  const id = parseId(req.params.id)
  if (!id) return res.status(400).json({ error: '會員編號無效。' })
  const member = db.prepare("SELECT display_name FROM users WHERE id = ? AND role = 'member'").get(id)
  if (!member) return res.status(404).json({ error: '找不到這位會員。' })
  db.prepare('UPDATE users SET phone_bonus_claimed_at = NULL WHERE id = ?').run(id)
  writeAudit(req.user, 'member.phone_bonus_reset', 'member', id, member.display_name)
  res.json({ success: true })
})

app.post('/api/admin/members/:id/points', (req, res) => {
  const userId = parseId(req.params.id)
  if (!userId) return res.status(400).json({ error: '會員編號無效。' })
  const amount = Number(req.body.amount)
  const description = String(req.body.description || '').trim()
  if (!Number.isSafeInteger(amount) || amount === 0 || Math.abs(amount) > 1_000_000) {
    return res.status(400).json({ error: '點數異動需為不超過 1,000,000 的非零整數。' })
  }
  if (description.length < 3 || description.length > 120) return res.status(400).json({ error: '請填寫 3 至 120 個字元的異動原因。' })
  try {
    const balance = addPoints(userId, amount, 'admin_adjustment', description)
    writeAudit(req.user, 'member.points', 'member', userId, `${amount > 0 ? '+' : ''}${amount}：${description}`)
    return res.json({ balance })
  } catch (error) {
    if (error.message === '找不到會員。') return res.status(404).json({ error: error.message })
    if (error.message === '點數不足，無法扣除。') return res.status(409).json({ error: error.message })
    console.error('Point adjustment failed:', error)
    return res.status(500).json({ error: '點數異動失敗。' })
  }
})

app.get('/api/admin/referrals', (_req, res) => {
  const referrals = db.prepare(`
    SELECT referrals.id, referrer.email AS referrerEmail, referrer.display_name AS referrerName,
           invited.email AS invitedEmail, invited.display_name AS invitedName,
           referrals.reward_status AS rewardStatus, referrals.referral_code AS referralCode,
           referrals.created_at AS createdAt
    FROM referrals
    JOIN users AS referrer ON referrer.id = referrals.referrer_id
    JOIN users AS invited ON invited.id = referrals.referred_id
    ORDER BY referrals.id DESC LIMIT 200
  `).all()
  res.json({ referrals })
})

app.get('/api/admin/banners', (_req, res) => {
  const banners = db.prepare(`
    SELECT id, title, subtitle, is_enabled AS enabled, created_at AS createdAt
    FROM banners ORDER BY id DESC
  `).all()
  res.json({ banners })
})
app.get('/api/admin/payment-callbacks', (req, res) => {
  const requested = Number.parseInt(req.query.limit, 10)
  const limit = Number.isSafeInteger(requested) ? Math.min(Math.max(requested, 1), 200) : 50
  const callbacks = db.prepare(`
    SELECT id, method, ip, content_type AS contentType,
           query_data AS queryData, body_data AS bodyData, created_at AS createdAt
    FROM payment_callbacks ORDER BY id DESC LIMIT ?
  `).all(limit).map(({ queryData, bodyData, ...rest }) => ({
    ...rest,
    queryData: parseStoredText(queryData),
    bodyData: parseStoredText(bodyData),
  }))
  res.json({ callbacks })
})
app.get('/api/admin/payment-callbacks/:id', (req, res) => {
  const id = parseId(req.params.id)
  if (!id) return res.status(400).json({ error: '回調編號無效。' })
  const row = db.prepare(`
    SELECT id, method, ip, content_type AS contentType,
           query_data AS queryData, body_data AS bodyData, created_at AS createdAt
    FROM payment_callbacks WHERE id = ?
  `).get(id)
  if (!row) return res.status(404).json({ error: '找不到這筆回調。' })
  const { queryData, bodyData, ...rest } = row
  res.json({ callback: { ...rest, queryData: parseStoredText(queryData), bodyData: parseStoredText(bodyData) } })
})

// GASH 儲值訂單：後台可查看狀態、手動查單與補請款，並可立即觸發一次批次對帳。
app.get('/api/admin/gash/orders', (req, res) => {
  const requested = Number.parseInt(req.query.limit, 10)
  const limit = Number.isSafeInteger(requested) ? Math.min(Math.max(requested, 1), 200) : 50
  const status = text(req.query.status, 20).toUpperCase()
  const rows = db.prepare(`
    SELECT gash_orders.*, users.email AS user_email, users.display_name AS user_name
    FROM gash_orders JOIN users ON users.id = gash_orders.user_id
    ${status ? 'WHERE gash_orders.status = ?' : ''}
    ORDER BY gash_orders.id DESC LIMIT ?
  `).all(...(status ? [status, limit] : [limit]))
  res.json({
    configured: isGashConfigured(),
    environment: gashConfig.environment,
    currency: gashConfig.currency,
    pointsPerTwd: getPointsPerTwd(),
    orders: rows.map((row) => ({
      ...gashOrderView(row),
      userId: row.user_id,
      userEmail: row.user_email,
      userName: row.user_name,
      notifyCount: row.notify_count,
      queryCount: row.query_count,
      lastQueryAt: row.last_query_at,
    })),
  })
})

app.get('/api/admin/gash/orders/:orderId', (req, res) => {
  const order = db.prepare(`
    SELECT gash_orders.*, users.email AS user_email, users.display_name AS user_name
    FROM gash_orders JOIN users ON users.id = gash_orders.user_id
    WHERE order_id = ?
  `).get(String(req.params.orderId || ''))
  if (!order) return res.status(404).json({ error: '找不到這筆訂單。' })
  const events = db.prepare(`
    SELECT id, source, status, rcode, detail, payload, created_at AS createdAt
    FROM gash_events WHERE order_id = ? ORDER BY id DESC LIMIT 50
  `).all(order.order_id)
  res.json({
    order: {
      ...gashOrderView(order),
      userId: order.user_id,
      userEmail: order.user_email,
      userName: order.user_name,
      requestPayload: order.request_payload,
      lastPayload: order.last_payload,
    },
    events,
  })
})

app.post('/api/admin/gash/orders/:orderId/query', async (req, res) => {
  if (!isGashConfigured()) return res.status(503).json({ error: 'GASH 尚未設定完成。' })
  const result = await queryGashOrderNow(req.params.orderId, { source: 'ADMIN_QUERY' })
  if (!result.ok) return res.status(502).json({ error: `查單失敗（${result.reason}）` })
  writeAudit(req.user, 'gash.query', 'gash_order', req.params.orderId, result.outcome)
  return res.json({ order: gashOrderView(findGashOrder(req.params.orderId)), outcome: result.outcome })
})

app.post('/api/admin/gash/orders/:orderId/settle', async (req, res) => {
  if (!isGashConfigured()) return res.status(503).json({ error: 'GASH 尚未設定完成。' })
  const result = await settleGashOrderNow(req.params.orderId)
  if (!result.ok) return res.status(502).json({ error: `請款失敗（${result.reason || result.rcode}）` })
  writeAudit(req.user, 'gash.settle', 'gash_order', req.params.orderId, result.rcode)
  return res.json({ order: gashOrderView(findGashOrder(req.params.orderId)), rcode: result.rcode })
})

app.post('/api/admin/gash/reconcile', async (req, res) => {
  if (!isGashConfigured()) return res.status(503).json({ error: 'GASH 尚未設定完成。' })
  const result = await runGashReconcile()
  writeAudit(req.user, 'gash.reconcile', 'gash', '', `查單 ${result.queried ?? 0}／請款 ${result.settled ?? 0}`)
  return res.json(result)
})

app.post('/api/admin/banners', (req, res) => {
  const title = text(req.body.title, 100)
  const subtitle = text(req.body.subtitle, 180)
  if (title.length < 2) return res.status(400).json({ error: '活動標題需為 2 至 100 個字元。' })
  const result = db.prepare('INSERT INTO banners (title, subtitle) VALUES (?, ?)').run(title, subtitle)
  writeAudit(req.user, 'banner.create', 'banner', result.lastInsertRowid, title)
  res.status(201).json({ id: result.lastInsertRowid })
})

app.patch('/api/admin/banners/:id', (req, res) => {
  const id = parseId(req.params.id)
  if (!id) return res.status(400).json({ error: '公告編號無效。' })
  const fields = []
  const values = []
  if (req.body.enabled !== undefined) {
    if (typeof req.body.enabled !== 'boolean') return res.status(400).json({ error: '請提供活動顯示狀態。' })
    fields.push('is_enabled = ?')
    values.push(req.body.enabled ? 1 : 0)
  }
  if (req.body.title !== undefined) {
    const title = text(req.body.title, 100)
    if (title.length < 2) return res.status(400).json({ error: '活動標題需為 2 至 100 個字元。' })
    fields.push('title = ?')
    values.push(title)
  }
  if (req.body.subtitle !== undefined) {
    fields.push('subtitle = ?')
    values.push(text(req.body.subtitle, 180))
  }
  if (!fields.length) return res.status(400).json({ error: '沒有可更新的欄位。' })
  const result = db.prepare(`UPDATE banners SET ${fields.join(', ')} WHERE id = ?`).run(...values, id)
  if (result.changes === 0) return res.status(404).json({ error: '找不到這個活動。' })
  writeAudit(req.user, 'banner.update', 'banner', id)
  res.json({ success: true })
})

app.delete('/api/admin/banners/:id', (req, res) => {
  const id = parseId(req.params.id)
  if (!id) return res.status(400).json({ error: '公告編號無效。' })
  const banner = db.prepare('SELECT title FROM banners WHERE id = ?').get(id)
  if (!banner) return res.status(404).json({ error: '找不到這個活動。' })
  db.prepare('DELETE FROM banners WHERE id = ?').run(id)
  writeAudit(req.user, 'banner.delete', 'banner', id, banner.title)
  res.json({ success: true })
})

// ---- 後台：儲值彩金規則 ----
const parseBonusRuleBody = (body) => {
  const name = text(body.name, 60)
  if (name.length < 2) return { error: '規則名稱需為 2 至 60 個字元。' }
  const kind = String(body.kind || 'first')
  if (!['first', 'each'].includes(kind)) return { error: '彩金條件需為 first（首次儲值）或 each（每筆儲值）。' }
  const minAmount = Number(body.minAmount)
  if (!Number.isFinite(minAmount) || minAmount < 0 || minAmount > 1_000_000) {
    return { error: '儲值門檻需為 0 至 1,000,000 的數字（TWD）。' }
  }
  const rewardType = String(body.rewardType || 'percent')
  if (!['percent', 'fixed'].includes(rewardType)) return { error: '彩金類型需為 percent（百分比）或 fixed（固定點數）。' }
  const rewardValue = Number(body.rewardValue)
  const maxValue = rewardType === 'percent' ? 100 : 10_000_000
  if (!Number.isFinite(rewardValue) || rewardValue <= 0 || rewardValue > maxValue) {
    return { error: `彩金數值需為大於 0 且不超過 ${maxValue} 的數字。` }
  }
  const maxRewardPoints = Number(body.maxRewardPoints ?? 0)
  if (!Number.isSafeInteger(maxRewardPoints) || maxRewardPoints < 0 || maxRewardPoints > 10_000_000) {
    return { error: '彩金上限需為 0 至 10,000,000 的整數（0 表示不設上限）。' }
  }
  return { value: { name, kind, minAmount, rewardType, rewardValue, maxRewardPoints } }
}

app.get('/api/admin/deposit-bonus', (_req, res) => {
  const rules = db.prepare('SELECT * FROM deposit_bonus_rules ORDER BY id DESC').all()
  const claims = db.prepare(`
    SELECT deposit_bonus_claims.id, deposit_bonus_claims.order_id, deposit_bonus_claims.points,
           deposit_bonus_claims.created_at, deposit_bonus_rules.name AS rule_name,
           users.display_name
    FROM deposit_bonus_claims
    LEFT JOIN deposit_bonus_rules ON deposit_bonus_rules.id = deposit_bonus_claims.rule_id
    LEFT JOIN users ON users.id = deposit_bonus_claims.user_id
    ORDER BY deposit_bonus_claims.id DESC LIMIT 50
  `).all().map((row) => ({
    id: row.id,
    orderId: row.order_id,
    ruleName: row.rule_name || '',
    userName: row.display_name || '',
    points: row.points,
    createdAt: row.created_at,
  }))
  res.json({ rules: rules.map(depositBonusRuleView), claims })
})

app.post('/api/admin/deposit-bonus', (req, res) => {
  const parsed = parseBonusRuleBody(req.body)
  if (parsed.error) return res.status(400).json({ error: parsed.error })
  const rule = parsed.value
  if (req.body.enabled !== undefined && typeof req.body.enabled !== 'boolean') {
    return res.status(400).json({ error: '請提供規則啟用狀態。' })
  }
  const result = db.prepare(`
    INSERT INTO deposit_bonus_rules
      (name, kind, min_amount, reward_type, reward_value, max_reward_points, is_enabled)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    rule.name, rule.kind, rule.minAmount, rule.rewardType, rule.rewardValue, rule.maxRewardPoints,
    req.body.enabled === false ? 0 : 1,
  )
  writeAudit(req.user, 'deposit_bonus.create', 'deposit_bonus_rule', result.lastInsertRowid, rule.name)
  res.status(201).json({ id: result.lastInsertRowid })
})

app.patch('/api/admin/deposit-bonus/:id', (req, res) => {
  const id = parseId(req.params.id)
  if (!id) return res.status(400).json({ error: '規則編號無效。' })
  const existing = db.prepare('SELECT * FROM deposit_bonus_rules WHERE id = ?').get(id)
  if (!existing) return res.status(404).json({ error: '找不到這條彩金規則。' })
  if (req.body.enabled !== undefined && typeof req.body.enabled !== 'boolean') {
    return res.status(400).json({ error: '請提供規則啟用狀態。' })
  }
  // 只更新有送的欄位；沒送的沿用資料庫目前值再整組驗證。
  const parsed = parseBonusRuleBody({
    name: req.body.name ?? existing.name,
    kind: req.body.kind ?? existing.kind,
    minAmount: req.body.minAmount ?? existing.min_amount,
    rewardType: req.body.rewardType ?? existing.reward_type,
    rewardValue: req.body.rewardValue ?? existing.reward_value,
    maxRewardPoints: req.body.maxRewardPoints ?? existing.max_reward_points,
  })
  if (parsed.error) return res.status(400).json({ error: parsed.error })
  const rule = parsed.value
  const enabled = req.body.enabled === undefined ? existing.is_enabled : (req.body.enabled ? 1 : 0)
  db.prepare(`
    UPDATE deposit_bonus_rules
    SET name = ?, kind = ?, min_amount = ?, reward_type = ?, reward_value = ?, max_reward_points = ?, is_enabled = ?
    WHERE id = ?
  `).run(rule.name, rule.kind, rule.minAmount, rule.rewardType, rule.rewardValue, rule.maxRewardPoints, enabled, id)
  writeAudit(req.user, 'deposit_bonus.update', 'deposit_bonus_rule', id, rule.name)
  res.json({ success: true })
})

app.delete('/api/admin/deposit-bonus/:id', (req, res) => {
  const id = parseId(req.params.id)
  if (!id) return res.status(400).json({ error: '規則編號無效。' })
  const existing = db.prepare('SELECT name FROM deposit_bonus_rules WHERE id = ?').get(id)
  if (!existing) return res.status(404).json({ error: '找不到這條彩金規則。' })
  db.prepare('DELETE FROM deposit_bonus_rules WHERE id = ?').run(id)
  writeAudit(req.user, 'deposit_bonus.delete', 'deposit_bonus_rule', id, existing.name)
  res.json({ success: true })
})

// ---- 後台：聊天頻道管理 ----
app.get('/api/admin/chat/messages', (req, res) => {
  const limit = Math.min(200, Math.max(20, Number(req.query.limit) || 100))
  const keyword = text(req.query.q, 60).toLowerCase()
  const rows = db.prepare(`
    SELECT chat_messages.id, chat_messages.user_id, chat_messages.kind, chat_messages.content,
           chat_messages.is_deleted, chat_messages.deleted_by, chat_messages.created_at,
           users.display_name, users.email, users.vip_level
    FROM chat_messages LEFT JOIN users ON users.id = chat_messages.user_id
    ORDER BY chat_messages.id DESC LIMIT 200
  `).all().filter((row) => (
    !keyword || `${row.display_name || ''} ${row.email || ''} ${row.content}`.toLowerCase().includes(keyword)
  )).slice(0, limit)
  res.json({
    enabled: chatEnabled(),
    messages: rows.map((row) => ({
      ...chatMessageView(row),
      userEmail: row.email || '',
      deletedBy: row.deleted_by || '',
    })),
  })
})

// 刪除訊息：軟刪除（保留原始內容與刪除者供稽核），前台不再顯示。
app.delete('/api/admin/chat/messages/:id', (req, res) => {
  const id = parseId(req.params.id)
  if (!id) return res.status(400).json({ error: '訊息編號無效。' })
  const row = db.prepare('SELECT id, content, kind FROM chat_messages WHERE id = ?').get(id)
  if (!row) return res.status(404).json({ error: '找不到這則訊息。' })
  db.prepare('UPDATE chat_messages SET is_deleted = 1, deleted_by = ? WHERE id = ?').run(req.user.email || '', id)
  writeAudit(req.user, 'chat.delete', 'chat_message', id, `${row.kind}：${String(row.content).slice(0, 60)}`)
  res.json({ success: true })
})

const chatBroadcastView = (row) => ({
  id: row.id,
  content: row.content,
  intervalMinutes: row.interval_minutes,
  enabled: row.is_enabled === 1,
  lastSentAt: row.last_sent_at || '',
  createdAt: row.created_at,
})

app.get('/api/admin/chat/broadcasts', (_req, res) => {
  const rows = db.prepare('SELECT * FROM chat_broadcasts ORDER BY id DESC').all()
  res.json({ broadcasts: rows.map(chatBroadcastView) })
})

app.post('/api/admin/chat/broadcasts', (req, res) => {
  const content = text(req.body.content, 200)
  if (content.length < 2) return res.status(400).json({ error: '廣播內容需為 2 至 200 個字元。' })
  const interval = Number(req.body.intervalMinutes)
  if (!Number.isSafeInteger(interval) || interval < 1 || interval > 1440) {
    return res.status(400).json({ error: '廣播間隔需為 1 至 1440 分鐘的整數。' })
  }
  const result = db.prepare('INSERT INTO chat_broadcasts (content, interval_minutes) VALUES (?, ?)')
    .run(content, interval)
  writeAudit(req.user, 'chat.broadcast_rule_create', 'chat_broadcast', result.lastInsertRowid, content.slice(0, 60))
  res.status(201).json({ id: result.lastInsertRowid })
})

app.patch('/api/admin/chat/broadcasts/:id', (req, res) => {
  const id = parseId(req.params.id)
  if (!id) return res.status(400).json({ error: '廣播編號無效。' })
  const fields = []
  const values = []
  if (req.body.enabled !== undefined) {
    if (typeof req.body.enabled !== 'boolean') return res.status(400).json({ error: '請提供廣播啟用狀態。' })
    fields.push('is_enabled = ?')
    values.push(req.body.enabled ? 1 : 0)
  }
  if (req.body.content !== undefined) {
    const content = text(req.body.content, 200)
    if (content.length < 2) return res.status(400).json({ error: '廣播內容需為 2 至 200 個字元。' })
    fields.push('content = ?')
    values.push(content)
  }
  if (req.body.intervalMinutes !== undefined) {
    const interval = Number(req.body.intervalMinutes)
    if (!Number.isSafeInteger(interval) || interval < 1 || interval > 1440) {
      return res.status(400).json({ error: '廣播間隔需為 1 至 1440 分鐘的整數。' })
    }
    fields.push('interval_minutes = ?')
    values.push(interval)
  }
  if (!fields.length) return res.status(400).json({ error: '沒有可更新的欄位。' })
  const result = db.prepare(`UPDATE chat_broadcasts SET ${fields.join(', ')} WHERE id = ?`).run(...values, id)
  if (result.changes === 0) return res.status(404).json({ error: '找不到這則廣播規則。' })
  writeAudit(req.user, 'chat.broadcast_rule_update', 'chat_broadcast', id)
  res.json({ success: true })
})

app.delete('/api/admin/chat/broadcasts/:id', (req, res) => {
  const id = parseId(req.params.id)
  if (!id) return res.status(400).json({ error: '廣播編號無效。' })
  const row = db.prepare('SELECT content FROM chat_broadcasts WHERE id = ?').get(id)
  if (!row) return res.status(404).json({ error: '找不到這則廣播規則。' })
  db.prepare('DELETE FROM chat_broadcasts WHERE id = ?').run(id)
  writeAudit(req.user, 'chat.broadcast_rule_delete', 'chat_broadcast', id, String(row.content).slice(0, 60))
  res.json({ success: true })
})

// 立即發送一則官方廣播（不用等自動廣播間隔）。
app.post('/api/admin/chat/broadcast', (req, res) => {
  const content = text(req.body.content, 200)
  if (content.length < 2) return res.status(400).json({ error: '廣播內容需為 2 至 200 個字元。' })
  const result = db.prepare("INSERT INTO chat_messages (user_id, kind, content) VALUES (NULL, 'broadcast', ?)")
    .run(content)
  writeAudit(req.user, 'chat.broadcast', 'chat_message', result.lastInsertRowid, content.slice(0, 60))
  res.status(201).json({ id: result.lastInsertRowid })
})

app.get('/api/admin/audit-logs', (req, res) => {
  const limit = Math.min(300, Math.max(20, Number(req.query.limit) || 100))
  const logs = db.prepare(`
    SELECT id, actor_email AS actorEmail, action, target_type AS targetType,
           target_id AS targetId, detail, created_at AS createdAt
    FROM admin_audit_logs ORDER BY id DESC LIMIT ?
  `).all(limit)
  res.json({ logs })
})

app.get('/api/admin/settings', (_req, res) => {
  res.json({ settings: settingsMap() })
})

app.patch('/api/admin/settings', (req, res) => {
  const updates = []
  const values = []
  if (req.body.announcement !== undefined) {
    const announcement = text(req.body.announcement, 200)
    if (announcement.length < 2) return res.status(400).json({ error: '前台公告需為 2 至 200 個字元。' })
    updates.push('announcement')
    values.push(announcement)
  }
  if (req.body.maintenanceMode !== undefined) {
    if (typeof req.body.maintenanceMode !== 'boolean') return res.status(400).json({ error: '請提供維護模式狀態。' })
    updates.push('maintenanceMode')
    values.push(req.body.maintenanceMode ? '1' : '0')
  }
  // 手機綁定獎勵：是否自動派點、派多少點、綁定後升到哪個 VIP 等級（0 = 不升級）。
  if (req.body.phoneBindBonusEnabled !== undefined) {
    if (typeof req.body.phoneBindBonusEnabled !== 'boolean') return res.status(400).json({ error: '請提供綁定派點啟用狀態。' })
    updates.push('phoneBindBonusEnabled')
    values.push(req.body.phoneBindBonusEnabled ? '1' : '0')
  }
  if (req.body.phoneBindBonusPoints !== undefined) {
    const points = Number(req.body.phoneBindBonusPoints)
    if (!Number.isSafeInteger(points) || points < 0 || points > 1_000_000) {
      return res.status(400).json({ error: '綁定贈點需為 0 至 1,000,000 的整數。' })
    }
    updates.push('phoneBindBonusPoints')
    values.push(String(points))
  }
  if (req.body.phoneBindVipLevel !== undefined) {
    const level = Number(req.body.phoneBindVipLevel)
    if (!Number.isSafeInteger(level) || level < 0 || level > 6) {
      return res.status(400).json({ error: '綁定升級 VIP 等級需為 0 至 6 的整數（0 表示不升級）。' })
    }
    updates.push('phoneBindVipLevel')
    values.push(String(level))
  }
  // 點數匯率：遊戲換算（1 單位幣別 = N 點）與儲值換算（1 TWD = N 點）都由後台維護，
  // 改完下一個請求即生效，前台／API 顯示的換算數字會同步更新。
  if (req.body.pointsPerCurrency !== undefined) {
    const rate = Number(req.body.pointsPerCurrency)
    if (!Number.isSafeInteger(rate) || rate < 1 || rate > 100_000) {
      return res.status(400).json({ error: '遊戲點數匯率需為 1 至 100,000 的整數（1 單位幣別可換得的點數）。' })
    }
    updates.push('pointsPerCurrency')
    values.push(String(rate))
  }
  if (req.body.pointsPerTwd !== undefined) {
    const rate = Number(req.body.pointsPerTwd)
    if (!Number.isSafeInteger(rate) || rate < 1 || rate > 100_000) {
      return res.status(400).json({ error: '儲值點數匯率需為 1 至 100,000 的整數（1 TWD 可換得的點數）。' })
    }
    updates.push('pointsPerTwd')
    values.push(String(rate))
  }
  // VIP 自動升級制度：開關、首儲保底等級、累積儲值（TWD）與累積押注（點）門檻。
  if (req.body.vipAutoUpgradeEnabled !== undefined) {
    if (typeof req.body.vipAutoUpgradeEnabled !== 'boolean') {
      return res.status(400).json({ error: '請提供 VIP 自動升級啟用狀態。' })
    }
    updates.push('vipAutoUpgradeEnabled')
    values.push(req.body.vipAutoUpgradeEnabled ? '1' : '0')
  }
  if (req.body.vipFirstDepositLevel !== undefined) {
    const level = Number(req.body.vipFirstDepositLevel)
    if (!Number.isSafeInteger(level) || level < 0 || level > 6) {
      return res.status(400).json({ error: '首儲保底 VIP 等級需為 0 至 6 的整數（0 表示不升級）。' })
    }
    updates.push('vipFirstDepositLevel')
    values.push(String(level))
  }
  if (req.body.vipDepositThresholds !== undefined) {
    const list = parseThresholdPayload(req.body.vipDepositThresholds, 'amount')
    if (!list) return res.status(400).json({ error: '累積儲值門檻格式錯誤（每級需有 level 3～6 與非負整數 amount）。' })
    updates.push('vipDepositThresholds')
    values.push(JSON.stringify(list))
  }
  if (req.body.vipBetThresholds !== undefined) {
    const list = parseThresholdPayload(req.body.vipBetThresholds, 'points')
    if (!list) return res.status(400).json({ error: '累積押注門檻格式錯誤（每級需有 level 3～6 與非負整數 points）。' })
    updates.push('vipBetThresholds')
    values.push(JSON.stringify(list))
  }
  // 聊天頻道開關。
  if (req.body.chatEnabled !== undefined) {
    if (typeof req.body.chatEnabled !== 'boolean') return res.status(400).json({ error: '請提供聊天頻道啟用狀態。' })
    updates.push('chatEnabled')
    values.push(req.body.chatEnabled ? '1' : '0')
  }
  if (!updates.length) return res.status(400).json({ error: '沒有可更新的設定。' })
  setSettings(Object.fromEntries(updates.map((key, index) => [key, values[index]])))
  writeAudit(req.user, 'settings.update', 'settings', '', updates.join(', '))
  res.json({ settings: settingsMap() })
})

app.post('/api/admin/staff', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase()
  const displayName = text(req.body.displayName, 40)
  const password = String(req.body.password || '')
  if (!isEmail(email)) return res.status(400).json({ error: '請輸入有效的電子郵件。' })
  if (displayName.length < 2) return res.status(400).json({ error: '暱稱需為 2 至 40 個字元。' })
  if (password.length < 12) return res.status(400).json({ error: '工作人員密碼需至少 12 個字元。' })
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) return res.status(409).json({ error: '此電子郵件已註冊。' })
  const id = createUser({ email, displayName, password, role: 'admin' })
  writeAudit(req.user, 'staff.create', 'user', id, email)
  res.status(201).json({ id })
})

app.get('/api/admin/staff', (_req, res) => {
  const staff = db.prepare(`
    SELECT id, email, display_name AS displayName, is_active AS isActive, created_at AS createdAt
    FROM users WHERE role = 'admin' ORDER BY id
  `).all()
  res.json({ staff })
})

app.use('/api', (_req, res) => res.status(404).json({ error: '找不到這個 API。' }))
app.use((error, _req, res, _next) => {
  console.error('Request failed:', error)
  if (res.headersSent) return
  res.status(500).json({ error: '伺服器發生錯誤，請稍後再試。' })
})

export default app
export { categories, isProduction }
