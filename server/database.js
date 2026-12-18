import Database from 'better-sqlite3'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

const databasePath = resolve(process.env.DATABASE_PATH || 'data/kingtanji.sqlite')
mkdirSync(dirname(databasePath), { recursive: true })

export const db = new Database(databasePath)
db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'admin')),
    referral_code TEXT NOT NULL UNIQUE,
    points INTEGER NOT NULL DEFAULT 0 CHECK (points >= 0),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS referrals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    referrer_id INTEGER NOT NULL REFERENCES users(id),
    referred_id INTEGER NOT NULL UNIQUE REFERENCES users(id),
    referral_code TEXT NOT NULL,
    reward_status TEXT NOT NULL DEFAULT 'policy_pending',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS wallet_ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    entry_type TEXT NOT NULL,
    amount INTEGER NOT NULL,
    balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
    description TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS games (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    provider TEXT NOT NULL DEFAULT '',
    artwork TEXT NOT NULL DEFAULT '',
    is_enabled INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS banners (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    subtitle TEXT NOT NULL DEFAULT '',
    is_enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS admin_audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    actor_email TEXT NOT NULL DEFAULT '',
    action TEXT NOT NULL,
    target_type TEXT NOT NULL DEFAULT '',
    target_id TEXT NOT NULL DEFAULT '',
    detail TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS payment_callbacks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    method TEXT NOT NULL,
    ip TEXT NOT NULL DEFAULT '',
    content_type TEXT NOT NULL DEFAULT '',
    query_data TEXT NOT NULL DEFAULT '{}',
    body_data TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS pga_transfers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id TEXT NOT NULL UNIQUE,
    user_id INTEGER NOT NULL REFERENCES users(id),
    direction TEXT NOT NULL CHECK (direction IN ('DEPOSIT', 'WITHDRAW')),
    points INTEGER NOT NULL,
    amount TEXT NOT NULL,
    currency TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING',
    tx_id TEXT,
    balance TEXT,
    error_code TEXT,
    response TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS pga_games (
    game_code TEXT PRIMARY KEY,
    provider_id TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL DEFAULT '',
    name_zh TEXT,
    game_type TEXT NOT NULL DEFAULT 'unknown',
    thumbnail_url TEXT NOT NULL DEFAULT '',
    currencies TEXT NOT NULL DEFAULT '[]',
    payload TEXT NOT NULL DEFAULT '{}',
    synced_at INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS pga_providers (
    provider_id TEXT PRIMARY KEY,
    name TEXT NOT NULL DEFAULT '',
    types TEXT NOT NULL DEFAULT '[]',
    icon_url TEXT NOT NULL DEFAULT '',
    payload TEXT NOT NULL DEFAULT '{}',
    synced_at INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS pga_wallet_transactions (
    tx_id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    kind TEXT NOT NULL DEFAULT '',
    points_delta INTEGER NOT NULL DEFAULT 0,
    currency TEXT NOT NULL,
    response_code TEXT NOT NULL,
    response_balance TEXT NOT NULL,
    payload TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'APPLIED',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  -- GASH POINT 線上金流訂單：COID 為我方訂單編號，RRN 為 GPS 交易編號。
  -- 每次回傳（RETURN_URL／主動通知／查單／請款）都需留存電文，供對帳與客訴追查。
  CREATE TABLE IF NOT EXISTS gash_orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id TEXT NOT NULL UNIQUE,
    user_id INTEGER NOT NULL REFERENCES users(id),
    amount TEXT NOT NULL,
    currency TEXT NOT NULL DEFAULT 'TWD',
    points INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING',
    pay_status TEXT NOT NULL DEFAULT '',
    rcode TEXT NOT NULL DEFAULT '',
    pay_rcode TEXT NOT NULL DEFAULT '',
    rrn TEXT NOT NULL DEFAULT '',
    paid TEXT NOT NULL DEFAULT '',
    erpc_verified INTEGER NOT NULL DEFAULT 0,
    credit_status TEXT NOT NULL DEFAULT 'NONE',
    settled INTEGER NOT NULL DEFAULT 0,
    settle_rcode TEXT NOT NULL DEFAULT '',
    notify_count INTEGER NOT NULL DEFAULT 0,
    query_count INTEGER NOT NULL DEFAULT 0,
    last_query_at TEXT,
    user_acctid TEXT NOT NULL DEFAULT '',
    request_payload TEXT NOT NULL DEFAULT '',
    last_payload TEXT NOT NULL DEFAULT '',
    tx_time TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_gash_orders_user ON gash_orders(user_id, id DESC);
  CREATE INDEX IF NOT EXISTS idx_gash_orders_status ON gash_orders(status, created_at);

  CREATE TABLE IF NOT EXISTS gash_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT '',
    rcode TEXT NOT NULL DEFAULT '',
    detail TEXT NOT NULL DEFAULT '',
    payload TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_gash_events_order ON gash_events(order_id, id DESC);

  -- 簡訊驗證碼：只存雜湊值與嘗試次數，原始驗證碼不落庫。
  CREATE TABLE IF NOT EXISTS sms_codes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    phone TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    purpose TEXT NOT NULL DEFAULT 'login',
    attempts INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT NOT NULL,
    consumed_at TEXT,
    request_ip TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_sms_codes_phone ON sms_codes(phone, id DESC);

  -- 儲值送彩金規則：kind=first（首次儲值）／each（每筆儲值）；
  -- reward_type=percent（儲值金額百分比換算點數）／fixed（固定點數）。
  CREATE TABLE IF NOT EXISTS deposit_bonus_rules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'first' CHECK (kind IN ('first', 'each')),
    min_amount REAL NOT NULL DEFAULT 0,
    reward_type TEXT NOT NULL DEFAULT 'percent' CHECK (reward_type IN ('percent', 'fixed')),
    reward_value REAL NOT NULL DEFAULT 0,
    max_reward_points INTEGER NOT NULL DEFAULT 0,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  -- 彩金發放紀錄：同一訂單、同一規則只發一次（UNIQUE）。
  CREATE TABLE IF NOT EXISTS deposit_bonus_claims (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    rule_id INTEGER NOT NULL REFERENCES deposit_bonus_rules(id) ON DELETE CASCADE,
    order_id TEXT NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users(id),
    points INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (rule_id, order_id)
  );
  CREATE INDEX IF NOT EXISTS idx_bonus_claims_user ON deposit_bonus_claims(user_id, id DESC);

  -- 聊天頻道訊息：kind=user（玩家留言）／broadcast（官方廣播）；is_deleted 為軟刪除。
  CREATE TABLE IF NOT EXISTS chat_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    kind TEXT NOT NULL DEFAULT 'user' CHECK (kind IN ('user', 'broadcast')),
    content TEXT NOT NULL,
    is_deleted INTEGER NOT NULL DEFAULT 0,
    deleted_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_chat_messages_created ON chat_messages(id DESC);

  -- 自動廣播規則：每隔 interval_minutes 分鐘在聊天頻道自動發一次廣告。
  CREATE TABLE IF NOT EXISTS chat_broadcasts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    content TEXT NOT NULL,
    interval_minutes INTEGER NOT NULL DEFAULT 30,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    last_sent_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`)

// 既有資料庫的欄位擴充：以 PRAGMA 檢查後才 ALTER，重複啟動不會出錯。
const ensureColumn = (table, column, definition) => {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all()
  if (!columns.some((item) => item.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${definition}`)
  }
}

ensureColumn('users', 'is_active', 'is_active INTEGER NOT NULL DEFAULT 1')
ensureColumn('games', 'description', "description TEXT NOT NULL DEFAULT ''")
ensureColumn('games', 'launch_url', "launch_url TEXT NOT NULL DEFAULT ''")
ensureColumn('games', 'sort_order', 'sort_order INTEGER NOT NULL DEFAULT 0')
// LINE Login 綁定欄位：一個 LINE 帳號只能綁定一個會員帳號。
ensureColumn('users', 'line_user_id', 'line_user_id TEXT')
ensureColumn('users', 'line_picture_url', "line_picture_url TEXT NOT NULL DEFAULT ''")
db.exec(`
  CREATE UNIQUE INDEX IF NOT EXISTS idx_users_line_user_id
  ON users(line_user_id) WHERE line_user_id IS NOT NULL
`)
// 簡訊登入：手機號碼需先由後台綁定，才能以驗證碼登入。
ensureColumn('users', 'phone', 'phone TEXT')
db.exec(`
  CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone
  ON users(phone) WHERE phone IS NOT NULL
`)

// VIP 等級：新會員預設 VIP1，綁定手機（或後台手動調整）可升等；僅升不降。
ensureColumn('users', 'vip_level', 'vip_level INTEGER NOT NULL DEFAULT 1')
// 手機綁定獎勵的派點時間：每個帳號只自動發一次，避免解除再綁重複領取。
ensureColumn('users', 'phone_bonus_claimed_at', 'phone_bonus_claimed_at TEXT')
// 會員帳號狀態：active（正常）／suspended（停權）／closed（關閉帳號），與 is_active 同步。
ensureColumn('users', 'account_status', "account_status TEXT NOT NULL DEFAULT 'active'")
// 舊資料只有 is_active=0，升級後視為停權（已設定 closed 的不會被改動）。
db.prepare("UPDATE users SET account_status = 'suspended' WHERE is_active = 0 AND account_status = 'active'").run()
// 聊天頻道禁言：chat_muted_until 為 UTC 時間（NULL 表示未禁言），到期自動解除。
ensureColumn('users', 'chat_muted_until', 'chat_muted_until TEXT')
ensureColumn('users', 'chat_mute_reason', "chat_mute_reason TEXT NOT NULL DEFAULT ''")

// 平台設定預設值：前台公告、維護模式、手機綁定獎勵與點數匯率都由後台維護。
// `INSERT OR IGNORE` 只補缺的鍵，已存在的值（含後台調整過的費率）不會被覆蓋；
// 環境變數只在建立新資料庫時當初始值，之後一律以後台設定的 `settings` 表為準。
const settingsDefaults = {
  announcement: '歡迎來到金探吉！遊戲內容與活動將陸續上線，敬請期待。',
  maintenanceMode: '0',
  phoneBindBonusEnabled: '1',
  phoneBindBonusPoints: '10000',
  phoneBindVipLevel: '2',
  // VIP 自動升級制度（後台「VIP 制度」維護）：門檻取自 VIP 條件表，可用後台調整。
  // 首儲後保底等級（0 = 不啟用首儲升級）、各級累積儲值（TWD）與累積押注（點）門檻。
  vipAutoUpgradeEnabled: '1',
  vipFirstDepositLevel: '3',
  vipDepositThresholds: JSON.stringify([
    { level: 3, amount: 1000 },
    { level: 4, amount: 5000 },
    { level: 5, amount: 10000 },
    { level: 6, amount: 20000 },
  ]),
  vipBetThresholds: JSON.stringify([
    { level: 3, points: 5000000 },
    { level: 4, points: 20000000 },
    { level: 5, points: 50000000 },
    { level: 6, points: 80000000 },
  ]),
  // 聊天頻道開關（後台「聊天管理」維護）。
  chatEnabled: '1',
  // 1 單位遊戲幣別（NTD）可換得的站內點數：進遊戲、轉入遊戲錢包時使用。
  // 1 TWD 可換得的站內點數：GASH 儲值頁與建立訂單時使用。
  // 兩者都是「預設值」，之後由後台「系統設定 → 點數匯率」維護；不再讀環境變數，
  // 避免同一件事有兩個設定來源（舊站的 PGA_POINTS_PER_CURRENCY／GASH_POINTS_PER_TWD 已停用）。
  pointsPerCurrency: '100',
  pointsPerTwd: '100',
}
const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)')
for (const [key, value] of Object.entries(settingsDefaults)) insertSetting.run(key, value)

const makeReferralCode = () => randomBytes(6).toString('base64url').slice(0, 8).toUpperCase()

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex')
  return { salt, passwordHash: scryptSync(password, salt, 64).toString('hex') }
}

function createUser({ email, displayName, password, role = 'member', lineUserId = null, pictureUrl = '' }) {
  const { salt, passwordHash } = hashPassword(password)
  let referralCode = makeReferralCode()
  while (db.prepare('SELECT 1 FROM users WHERE referral_code = ?').get(referralCode)) {
    referralCode = makeReferralCode()
  }

  return db.prepare(`
    INSERT INTO users (email, display_name, password_salt, password_hash, role, referral_code, line_user_id, line_picture_url)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(email, displayName, salt, passwordHash, role, referralCode, lineUserId, pictureUrl).lastInsertRowid
}

const bootstrapEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase()
const bootstrapPassword = process.env.ADMIN_PASSWORD
if (bootstrapEmail && bootstrapPassword) {
  if (bootstrapPassword.length < 12) {
    throw new Error('ADMIN_PASSWORD must contain at least 12 characters.')
  }
  const existing = db.prepare('SELECT id, role FROM users WHERE email = ?').get(bootstrapEmail)
  if (!existing) {
    createUser({
      email: bootstrapEmail,
      displayName: '平台管理員',
      password: bootstrapPassword,
      role: 'admin',
    })
    console.info(`Created bootstrap administrator: ${bootstrapEmail}`)
  } else if (existing.role !== 'admin') {
    throw new Error('ADMIN_EMAIL is already registered as a member; choose a different bootstrap email.')
  }
}

export function verifyPassword(user, password) {
  const candidate = scryptSync(password, user.password_salt, 64)
  const expected = Buffer.from(user.password_hash, 'hex')
  return candidate.length === expected.length && timingSafeEqual(candidate, expected)
}

// LINE Login：以 LINE User ID 取得會員，首次登入自動建立帳號。
// 以 LINE 建立的帳號沒有使用者知道的密碼（存隨機值），只能透過 LINE 登入；
// email 使用 line-{userId}@line.local 佔位，僅為滿足 users.email 的唯一鍵限制。
export function findOrCreateLineUser({ lineUserId, displayName, pictureUrl = '' }) {
  const existing = db.prepare('SELECT * FROM users WHERE line_user_id = ?').get(lineUserId)
  if (existing) {
    if (pictureUrl && pictureUrl !== existing.line_picture_url) {
      db.prepare('UPDATE users SET line_picture_url = ? WHERE id = ?').run(pictureUrl, existing.id)
      return db.prepare('SELECT * FROM users WHERE id = ?').get(existing.id)
    }
    return existing
  }

  const rawName = String(displayName || '').trim().slice(0, 40)
  const id = createUser({
    email: `line-${String(lineUserId).toLowerCase()}@line.local`,
    displayName: rawName.length >= 2 ? rawName : 'LINE 會員',
    password: randomBytes(24).toString('base64url'),
    lineUserId,
    pictureUrl,
  })
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id)
}

export { createUser }
