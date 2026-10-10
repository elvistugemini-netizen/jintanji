import 'dotenv/config'
import express from 'express'
import { rateLimit } from 'express-rate-limit'
import { createServer as createViteServer } from 'vite'
import { randomBytes, createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { db, createUser, verifyPassword } from './database.js'

const app = express()
const port = Number(process.env.PORT || 4173)
const isProduction = process.env.NODE_ENV === 'production'
const cookieName = 'kingtanji_session'
const sessionLifetimeMs = 14 * 24 * 60 * 60 * 1000
const categories = ['公道伯', '捕魚', '電子', '棋牌', '街機', '新品']

app.disable('x-powered-by')
app.use(express.json({ limit: '16kb' }))
app.use((_req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff')
  res.set('X-Frame-Options', 'DENY')
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  next()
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

const toPublicUser = (user) => ({
  id: user.id,
  email: user.email,
  displayName: user.display_name,
  role: user.role,
  referralCode: user.referral_code,
  points: user.points,
})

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
const setSessionCookie = (res, token) => res.cookie(cookieName, token, {
  httpOnly: true,
  secure: isProduction,
  sameSite: 'strict',
  path: '/',
  maxAge: sessionLifetimeMs,
})
const clearSessionCookie = (res) => res.clearCookie(cookieName, {
  httpOnly: true,
  secure: isProduction,
  sameSite: 'strict',
  path: '/',
})

function currentUser(req) {
  const token = cookieValue(req, cookieName)
  if (!token) return null
  return db.prepare(`
    SELECT users.* FROM sessions
    JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ? AND julianday(sessions.expires_at) > julianday('now')
  `).get(tokenDigest(token))
}

function requireUser(req, res, next) {
  const user = currentUser(req)
  if (!user) return res.status(401).json({ error: '請先登入。' })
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

app.get('/api/health', (_req, res) => res.json({ status: 'ok' }))
app.get('/api/me', (req, res) => {
  const user = currentUser(req)
  return res.json({ user: user ? toPublicUser(user) : null })
})
app.get('/api/games', (_req, res) => {
  const games = db.prepare(`
    SELECT id, name, category, provider, artwork, created_at AS createdAt
    FROM games WHERE is_enabled = 1 ORDER BY created_at DESC
  `).all()
  res.json({ games, categories })
})
app.get('/api/banners', (_req, res) => {
  const banners = db.prepare(`
    SELECT id, title, subtitle FROM banners WHERE is_enabled = 1 ORDER BY id
  `).all()
  res.json({ banners })
})

app.post('/api/auth/register', registrationLimiter, (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase()
  const displayName = String(req.body.displayName || '').trim()
  const password = String(req.body.password || '')
  const referralCode = String(req.body.referralCode || '').trim().toUpperCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: '請輸入有效的電子郵件。' })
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
  createSession(user.id, res)
  return res.json({ user: toPublicUser(user) })
})

app.post('/api/auth/logout', (req, res) => {
  const token = cookieValue(req, cookieName)
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenDigest(token))
  clearSessionCookie(res)
  return res.json({ success: true })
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

app.use('/api/admin', requireUser, requireAdmin)
app.get('/api/admin/overview', (_req, res) => {
  const totals = db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM users WHERE role = 'member') AS members,
      (SELECT COALESCE(SUM(points), 0) FROM users) AS pointsInCirculation,
      (SELECT COUNT(*) FROM games) AS games,
      (SELECT COUNT(*) FROM referrals WHERE reward_status = 'policy_pending') AS pendingReferrals
  `).get()
  res.json({ totals })
})
app.get('/api/admin/games', (_req, res) => {
  const games = db.prepare(`
    SELECT id, name, category, provider, artwork, is_enabled AS enabled,
           created_at AS createdAt
    FROM games ORDER BY id DESC
  `).all()
  res.json({ games })
})
app.post('/api/admin/games', (req, res) => {
  const name = String(req.body.name || '').trim()
  const category = String(req.body.category || '')
  const provider = String(req.body.provider || '').trim()
  const artwork = String(req.body.artwork || '')
  if (name.length < 2 || name.length > 80) return res.status(400).json({ error: '遊戲名稱需為 2 至 80 個字元。' })
  if (!categories.includes(category)) return res.status(400).json({ error: '請選擇有效的遊戲分類。' })
  const result = db.prepare(`
    INSERT INTO games (name, category, provider, artwork, is_enabled)
    VALUES (?, ?, ?, ?, 0)
  `).run(name, category, provider.slice(0, 80), artwork.slice(0, 180))
  res.status(201).json({ id: result.lastInsertRowid })
})
app.patch('/api/admin/games/:id', (req, res) => {
  const id = parseId(req.params.id)
  if (!id) return res.status(400).json({ error: '遊戲編號無效。' })
  const enabled = req.body.enabled === true ? 1 : req.body.enabled === false ? 0 : null
  if (enabled === null) return res.status(400).json({ error: '請提供啟用狀態。' })
  const result = db.prepare('UPDATE games SET is_enabled = ? WHERE id = ?').run(enabled, id)
  if (result.changes === 0) return res.status(404).json({ error: '找不到這款遊戲。' })
  res.json({ success: true })
})
app.get('/api/admin/members', (_req, res) => {
  const members = db.prepare(`
    SELECT id, email, display_name AS displayName, points,
           referral_code AS referralCode, created_at AS createdAt
    FROM users WHERE role = 'member' ORDER BY id DESC LIMIT 100
  `).all()
  res.json({ members })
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
    SELECT referrals.id, referrer.email AS referrerEmail,
           invited.email AS invitedEmail, referrals.reward_status AS rewardStatus,
           referrals.created_at AS createdAt
    FROM referrals
    JOIN users AS referrer ON referrer.id = referrals.referrer_id
    JOIN users AS invited ON invited.id = referrals.referred_id
    ORDER BY referrals.id DESC LIMIT 100
  `).all()
  res.json({ referrals })
})
app.get('/api/admin/banners', (_req, res) => {
  const banners = db.prepare(`
    SELECT id, title, subtitle, is_enabled AS enabled FROM banners ORDER BY id DESC
  `).all()
  res.json({ banners })
})
app.post('/api/admin/banners', (req, res) => {
  const title = String(req.body.title || '').trim()
  const subtitle = String(req.body.subtitle || '').trim()
  if (title.length < 2 || title.length > 100) return res.status(400).json({ error: '活動標題需為 2 至 100 個字元。' })
  if (subtitle.length > 180) return res.status(400).json({ error: '活動副標題不可超過 180 個字元。' })
  const result = db.prepare('INSERT INTO banners (title, subtitle) VALUES (?, ?)').run(title, subtitle)
  res.status(201).json({ id: result.lastInsertRowid })
})
app.patch('/api/admin/banners/:id', (req, res) => {
  const id = parseId(req.params.id)
  if (!id) return res.status(400).json({ error: '公告編號無效。' })
  const enabled = req.body.enabled === true ? 1 : req.body.enabled === false ? 0 : null
  if (enabled === null) return res.status(400).json({ error: '請提供活動顯示狀態。' })
  const result = db.prepare('UPDATE banners SET is_enabled = ? WHERE id = ?').run(enabled, id)
  if (result.changes === 0) return res.status(404).json({ error: '找不到這個活動。' })
  res.json({ success: true })
})

app.use('/api', (_req, res) => res.status(404).json({ error: '找不到這個 API。' }))
app.use((error, _req, res, _next) => {
  console.error('Request failed:', error)
  if (res.headersSent) return
  res.status(500).json({ error: '伺服器發生錯誤，請稍後再試。' })
})

async function start() {
  if (isProduction) {
    const distPath = resolve('dist')
    if (!existsSync(distPath)) throw new Error('Production build not found. Run npm run build first.')
    app.use(express.static(distPath))
    app.get(/.*/, (_req, res) => res.sendFile(resolve(distPath, 'index.html')))
  } else {
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'custom' })
    app.use(vite.middlewares)
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) return next()
      readFile(resolve('index.html'), 'utf8')
        .then((html) => vite.transformIndexHtml(req.originalUrl, html))
        .then((html) => res.status(200).set({ 'Content-Type': 'text/html' }).end(html))
        .catch(next)
    })
  }
  app.listen(port, '0.0.0.0', () => {
    console.info(`金探吉平台骨架已啟動：http://localhost:${port}`)
    if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) {
      console.info('管理員尚未建立。請依 README 設定 ADMIN_EMAIL 與 ADMIN_PASSWORD 後重啟。')
    }
  })
}

start().catch((error) => {
  console.error('Application startup failed:', error)
  process.exitCode = 1
})
