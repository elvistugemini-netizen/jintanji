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
`)

const makeReferralCode = () => randomBytes(6).toString('base64url').slice(0, 8).toUpperCase()

function createUser({ email, displayName, password, role = 'member' }) {
  const salt = randomBytes(16).toString('hex')
  const passwordHash = scryptSync(password, salt, 64).toString('hex')
  let referralCode = makeReferralCode()
  while (db.prepare('SELECT 1 FROM users WHERE referral_code = ?').get(referralCode)) {
    referralCode = makeReferralCode()
  }

  return db.prepare(`
    INSERT INTO users (email, display_name, password_salt, password_hash, role, referral_code)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(email, displayName, salt, passwordHash, role, referralCode).lastInsertRowid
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

export { createUser }
