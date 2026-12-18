import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  ArrowDownRight,
  Coins,
  Copy,
  Crown,
  ExternalLink,
  Gamepad2,
  Gift,
  Headphones,
  LogOut,
  Megaphone,
  MessageCircle,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Ticket,
  User,
  Wrench,
} from 'lucide-react'
import {
  api,
  brand,
  formatDateTime,
  formatPoints,
  officialUrl,
  playerUrl,
} from '@shared/api'
import { EmptyState, Dialog, Field, Spinner, useToast } from '@shared/ui'
// 法務頁（/privacy、/terms）與官網共用同一份條文，LINE Login Channel 兩個網址都要能開啟。
import { legalPageForUrl, legalPages } from '@shared/legal'
// 手機簡訊驗證碼登入（與官網共用同一個表單元件）。
import SmsLoginForm from '@shared/SmsLoginForm'

const views = [
  { id: 'lobby', label: '遊戲大廳', icon: Gamepad2 },
  { id: 'wallet', label: '我的錢包', icon: Coins },
  { id: 'chat', label: '聊天頻道', icon: MessageCircle },
  { id: 'referrals', label: '推薦好友', icon: Gift },
  { id: 'profile', label: '會員中心', icon: User },
]

const packs = [1000, 3000, 5000]
const providerPageSize = 24
const gameTypeLabels = {
  slots: '電子',
  live: '真人',
  sports: '體育',
  fish: '捕魚',
  table: '棋牌',
  virtual: '虛擬',
  crash: 'Crash',
  instant: '即時',
  arcade: '街機',
  bingo: 'Bingo',
  lotto: '彩球',
  unknown: '其他',
}
const gameTypeLabel = (type) => gameTypeLabels[type] || type || '其他'

// 供應商錯誤碼轉成玩家看得懂的訊息（原始碼直接顯示會令玩家以為「點不進去」）。
const launchErrorMessages = {
  PGA_NOT_CONFIGURED: '遊戲服務尚未開通，請稍後再試或聯繫客服。',
  CURRENCY_NOT_SUPPORTED: '此遊戲不支援目前幣別，請聯繫客服。',
  GAME_NOT_FOUND: '找不到這款遊戲，請重新整理頁面。',
  GAME_MAINTENANCE: '遊戲維護中，請稍後再試。',
  PROVIDER_MAINTENANCE: '廠商維護中，請稍後再試。',
  PLAYER_BLOCKED: '這個帳號目前無法進入遊戲，請聯繫客服。',
  INSUFFICIENT_FUNDS: '點數不足，請先儲值。',
  NETWORK_ERROR: '遊戲連線逾時，請再試一次。',
}
const launchErrorMessage = (error) => launchErrorMessages[error?.message] || error?.message || '遊戲開啟失敗，請稍後再試。'

// VIP 等級顯示：1~5 為 VIPn，6 級以上為 VVIP（與後端 vipLevelLabel 一致）。
const vipLevelName = (level) => {
  const value = Number(level)
  if (!Number.isSafeInteger(value) || value < 1) return 'VIP1'
  return value >= 6 ? 'VVIP' : `VIP${value}`
}

function newRequestId() {
  return window.crypto?.randomUUID
    ? window.crypto.randomUUID().replace(/-/g, '')
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
}

const emptySite = {
  settings: {
    announcement: '',
    maintenanceMode: false,
    // 後台設定的手機綁定獎勵（自動派點與升 VIP），預設不派點不升等。
    phoneBind: { bonusEnabled: false, bonusPoints: 0, vipLevel: 0 },
    // 後台設定的聊天頻道開關。
    chat: { enabled: true },
  },
  banners: [],
  categories: [],
}

// GASH 儲值完成後 GPS 會導回 ?view=wallet&gash=ok|fail&order=COID，這裡只讀一次用來提示。
const gashReturnInfo = (() => {
  const params = new URLSearchParams(window.location.search)
  const status = params.get('gash')
  return status ? { status, orderId: params.get('order') || '' } : null
})()

// LINE 登入完成後會導回 ?line=ok|reason，這裡轉成使用者看得懂的提示。
const lineLoginMessages = {
  unavailable: 'LINE 登入尚未啟用，請改用電子郵件登入。',
  state: '登入驗證逾時，請重新點選 LINE 登入。',
  cancelled: '已取消 LINE 登入。',
  token: 'LINE 登入失敗，請再試一次。',
  profile: '無法取得 LINE 個人資料，請再試一次。',
  inactive: '此帳號已停用，請聯繫客服。',
  error: 'LINE 登入失敗，請稍後再試。',
}
const lineReturnResult = new URLSearchParams(window.location.search).get('line') || ''

// 常用儲值面額（TWD），伺服器會再依 minAmount／maxAmount 過濾。
const gashPacks = [100, 300, 500, 1000, 3000, 5000]

const gashStatusLabels = {
  PENDING: '待確認',
  SUCCESS: '已入帳',
  FAILED: '交易失敗',
  REJECTED: '參數不符',
  CHARGEBACK: '已調退',
}

const gashStatusLabel = (status) => gashStatusLabels[status] || status || '—'

function initialView() {
  const requested = new URLSearchParams(window.location.search).get('view')
  return views.some((item) => item.id === requested) ? requested : 'lobby'
}

function App() {
  const [user, setUser] = useState(null)
  const [booting, setBooting] = useState(true)
  const [games, setGames] = useState([])
  const [site, setSite] = useState(emptySite)
  const [dataLoading, setDataLoading] = useState(true)
  const [view, setView] = useState(initialView)
  const [stage, setStage] = useState(null)
  const [providerGames, setProviderGames] = useState([])
  const [gameConfig, setGameConfig] = useState(null)
  const [activeGame, setActiveGame] = useState(null)
  // 後台設定簡訊商後才顯示「手機登入」分頁，避免出現收不到簡訊的按鈕。
  const [smsEnabled, setSmsEnabled] = useState(false)
  // 設定 LINE Channel 後才顯示「使用 LINE 登入」，避免按了才發現未啟用。
  const [lineEnabled, setLineEnabled] = useState(false)
  const { notify, toast } = useToast()
  // 法務頁不需登入即可閱讀，必須在登入畫面之前攔截。
  const legalDocument = legalPageForUrl(window.location)

  useEffect(() => {
    let active = true
    api('/api/me')
      .then(({ user: account }) => {
        if (active) setUser(account)
      })
      .catch(() => {})
      .finally(() => {
        if (active) setBooting(false)
      })
    return () => { active = false }
  }, [])

  const loadLobby = useCallback(async () => {
    setDataLoading(true)
    try {
      const [gameResponse, siteResponse] = await Promise.all([api('/api/games'), api('/api/site')])
      setGames(gameResponse.games)
      setSite({
        settings: siteResponse.settings,
        banners: siteResponse.banners,
        categories: siteResponse.categories,
      })
    } catch (error) {
      notify(error.message)
    } finally {
      setDataLoading(false)
    }
  }, [notify])

  useEffect(() => {
    if (user) loadLobby()
  }, [user, loadLobby])

  useEffect(() => {
    if (!user) return undefined
    let active = true
    api('/api/game/catalog')
      .then(({ games: catalog }) => {
        if (active) setProviderGames(catalog || [])
      })
      .catch(() => {})
    api('/api/game/config')
      .then((config) => {
        if (active) setGameConfig(config)
      })
      .catch(() => {})
    return () => { active = false }
  }, [user])

  useEffect(() => {
    document.title = legalDocument ? `${legalDocument.title}｜金探吉遊戲平台` : '金探吉遊戲平台'
  }, [legalDocument])

  useEffect(() => {
    let active = true
    api('/api/auth/methods')
      .then(({ methods }) => {
        if (!active) return
        setSmsEnabled(Boolean(methods?.sms))
        setLineEnabled(Boolean(methods?.line))
      })
      .catch(() => {})
    return () => { active = false }
  }, [])

  const refreshUser = useCallback(async () => {
    const { user: account } = await api('/api/me')
    setUser(account)
  }, [])

  // 從 GASH 付款頁導回時提示結果，並清掉網址參數避免重新整理時重複提示。
  useEffect(() => {
    if (!gashReturnInfo) return
    const url = new URL(window.location.href)
    url.searchParams.delete('gash')
    url.searchParams.delete('order')
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`)
    notify(gashReturnInfo.status === 'ok' ? 'GASH 儲值成功，點數已入帳。' : 'GASH 交易未完成，可到錢包查詢交易結果。')
    refreshUser().catch(() => {})
  }, [notify, refreshUser])

  // LINE 登入回呼（?line=...）提示結果並即時刷新登入狀態。
  useEffect(() => {
    if (!lineReturnResult) return
    const url = new URL(window.location.href)
    url.searchParams.delete('line')
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`)
    if (lineReturnResult !== 'ok') {
      notify(lineLoginMessages[lineReturnResult] || 'LINE 登入失敗，請再試一次。')
      return
    }
    refreshUser()
      .then(() => notify('LINE 登入成功，歡迎回來！'))
      .catch(() => {})
  }, [notify, refreshUser])

  async function openGame(game) {
    try {
      const response = await api(`/api/games/${game.id}/launch`, { method: 'POST' })
      setStage({ game, launchUrl: response.launchUrl })
    } catch (error) {
      if (error.status === 409 || error.status === 423) {
        setStage({ game, launchUrl: '', notice: error.message })
        return
      }
      if (error.status === 401) {
        setUser(null)
        notify('登入逾時，請重新登入。')
        return
      }
      notify(error.message)
    }
  }

  async function handleLogout() {
    try {
      await api('/api/auth/logout', { method: 'POST' })
    } catch {
      // 即使登出 API 失敗，仍清除前端登入狀態。
    }
    setUser(null)
    setView('lobby')
    setStage(null)
    notify('已安全登出')
  }

  if (legalDocument) {
    return <LegalScreen document={legalDocument} />
  }

  if (booting) {
    return (
      <div className="player-boot">
        <img src="/assets/kingtanji-brand.png" alt="金探吉" />
        <Spinner label="正在確認登入狀態…" />
      </div>
    )
  }

  if (!user) {
    return (
      <>
        <AuthScreen
          smsEnabled={smsEnabled}
          lineEnabled={lineEnabled}
          onAuthenticated={(account) => {
            setUser(account)
            notify(`歡迎${account.displayName}，祝你玩得愉快！`)
          }}
          notify={notify}
        />
        {toast}
      </>
    )
  }

  if (stage) {
    return (
      <>
        <GameStage
          stage={stage}
          user={user}
          onBack={() => setStage(null)}
          onLogout={handleLogout}
        />
        {toast}
      </>
    )
  }

  const chatEnabled = site.settings.chat?.enabled !== false
  const visibleViews = chatEnabled ? views : views.filter((item) => item.id !== 'chat')

  return (
    <div className="player-shell">
      <header className="player-header">
        <div className="player-width player-header-inner">
          <a className="player-brand" href={playerUrl} aria-label="金探吉遊戲平台首頁">
            <img src="/assets/kingtanji-brand.png" alt="金探吉" />
          </a>
          <nav className="player-nav" aria-label="主要功能">
            {visibleViews.map(({ id, label }) => (
              <button
                type="button"
                key={id}
                className={view === id ? 'active' : ''}
                onClick={() => setView(id)}
              >
                {label}
              </button>
            ))}
          </nav>
          <div className="player-header-actions">
            <button className="player-points" type="button" onClick={() => setView('wallet')}>
              <Coins size={16} /> {formatPoints(user.points)}
            </button>
            <a className="player-icon-link" href={officialUrl} target="_blank" rel="noreferrer" title="前往官方網站">
              <ExternalLink size={17} />
            </a>
            <button className="player-icon-link" type="button" onClick={handleLogout} title="登出">
              <LogOut size={17} />
            </button>
            <span className="player-avatar" aria-hidden="true">{user.displayName.slice(0, 1)}</span>
          </div>
        </div>
      </header>

      {site.settings.maintenanceMode && (
        <div className="player-alert">
          <Wrench size={15} /> 平台維護中，遊戲啟動暫停服務；錢包與會員功能仍可使用。
        </div>
      )}

      <main className="player-main">
        {(view === 'lobby' || (view === 'chat' && !chatEnabled)) && (
          <LobbyView
            games={games}
            providerGames={providerGames}
            gameConfig={gameConfig}
            site={site}
            loading={dataLoading}
            userName={user.displayName}
            onOpenGame={openGame}
            onOpenProviderGame={setActiveGame}
            onNavigate={setView}
          />
        )}
        {view === 'wallet' && (
          <WalletView
            user={user}
            notify={notify}
            onBalanceChange={refreshUser}
            returnInfo={gashReturnInfo}
          />
        )}
        {view === 'referrals' && <ReferralView user={user} notify={notify} />}
        {view === 'chat' && chatEnabled && <ChatView user={user} notify={notify} />}
        {view === 'profile' && (
          <ProfileView
            user={user}
            site={site}
            notify={notify}
            onUserChange={setUser}
            onLogout={handleLogout}
            onNavigate={setView}
          />
        )}
      </main>

      <footer className="player-footer">
        <div className="player-width">
          <p>金探吉遊戲平台　客服時間 09:00–00:00　官方 LINE {brand.lineId}</p>
          <p>遊戲點數僅供平台內遊玩，不可兌現或轉讓；未滿 18 歲請勿使用。</p>
          <p className="player-footer-links">
            <a href="/terms">服務條款</a>
            <span aria-hidden="true">·</span>
            <a href="/privacy">隱私權政策</a>
          </p>
        </div>
      </footer>

      <nav className="player-tabbar" aria-label="行動版功能選單">
        {visibleViews.map(({ id, label, icon: Icon }) => (
          <button type="button" key={id} className={view === id ? 'active' : ''} onClick={() => setView(id)}>
            <Icon size={18} /><span>{label}</span>
          </button>
        ))}
      </nav>
      {activeGame && (
        <GameDialog
          game={activeGame}
          user={user}
          onClose={() => setActiveGame(null)}
          onBalanceChange={refreshUser}
          notify={notify}
        />
      )}
      {toast}
    </div>
  )
}

// 法務頁（/privacy、/terms）：不需登入即可閱讀，供 LINE Login Channel 填寫公開網址。
function LegalScreen({ document: legalDocument }) {
  const otherPage = legalPages.find((page) => page.slug !== legalDocument.slug)

  return (
    <div className="legal-screen">
      <header className="legal-topbar">
        <a className="legal-topbar-brand" href="/" aria-label="回到金探吉遊戲平台">
          <img src="/assets/kingtanji-brand.png" alt="金探吉" />
        </a>
        <a className="legal-topbar-back" href="/"><ArrowLeft size={15} /> 回登入頁</a>
      </header>

      <main className="legal-main player-width">
        <p className="legal-eyebrow">LEGAL · {legalDocument.englishTitle}</p>
        <h1>{legalDocument.title}</h1>
        <p className="legal-meta">最後更新：{legalDocument.updatedAt}｜適用網站：ktj.ktj888.com、play.ktj888.com</p>
        <p className="legal-lead">{legalDocument.summary}</p>

        <nav className="legal-tabs" aria-label="法務文件">
          {legalPages.map((page) => (
            <a
              key={page.slug}
              href={page.path}
              className={page.slug === legalDocument.slug ? 'active' : ''}
              aria-current={page.slug === legalDocument.slug ? 'page' : undefined}
            >
              {page.title}
            </a>
          ))}
        </nav>

        <div className="legal-content">
          {legalDocument.sections.map((section) => (
            <section className="legal-section" key={section.heading}>
              <h2>{section.heading}</h2>
              {(section.paragraphs || []).map((text) => <p key={text}>{text}</p>)}
              {section.items && (
                <ul>
                  {section.items.map((item) => <li key={item}>{item}</li>)}
                </ul>
              )}
            </section>
          ))}
        </div>

        <div className="legal-actions">
          <a className="ktj-button ktj-button-gold" href={otherPage.path}>前往{otherPage.title}</a>
          <a className="ktj-button ktj-button-ghost" href="/">回遊戲平台</a>
        </div>
      </main>

      <footer className="player-footer">
        <div className="player-width">
          <p>金探吉遊戲平台　客服時間 09:00–00:00　官方 LINE {brand.lineId}</p>
          <p>遊戲點數僅供平台內遊玩，不可兌現或轉讓；未滿 18 歲請勿使用。</p>
        </div>
      </footer>
    </div>
  )
}

function AuthScreen({ onAuthenticated, notify, smsEnabled = false, lineEnabled = false }) {
  const [mode, setMode] = useState('login')
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState({
    displayName: '',
    email: '',
    password: '',
    referralCode: new URLSearchParams(window.location.search).get('ref') || '',
  })
  const isRegister = mode === 'register'
  const isSms = mode === 'sms'
  // Channel secret 只在伺服器端；導回網址交給後端驗白名單，這裡只帶前台網址。
  const lineLoginHref = `/api/auth/line?returnTo=${encodeURIComponent(`${window.location.origin}/`)}`

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    try {
      const response = await api(`/api/auth/${isRegister ? 'register' : 'login'}`, {
        method: 'POST',
        body: JSON.stringify(form),
      })
      onAuthenticated(response.user)
    } catch (error) {
      notify(error.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth-screen">
      <div className="auth-panel">
        <img className="auth-logo" src="/assets/kingtanji-brand.png" alt="金探吉" />
        <p className="auth-tagline">{brand.tagline}</p>
        <ul className="auth-points">
          <li><Sparkles size={16} /> 百款電子、棋牌、街機與捕魚遊戲</li>
          <li><Crown size={16} /> VIP 等級與專屬回饋</li>
          <li><Gift size={16} /> 推薦好友一起尋寶</li>
          <li><Headphones size={16} /> 客服時間 09:00–00:00</li>
        </ul>
        <div className="auth-panel-art" aria-hidden="true">
          <img src="/assets/kingtanji-logo.png" alt="" />
        </div>
        <p className="auth-panel-note">
          想先了解遊戲玩法與活動？<a href={officialUrl}>前往官方網站 <ArrowRight size={13} /></a>
        </p>
      </div>

      <div className="auth-card">
        <div className={`auth-tabs${smsEnabled ? ' auth-tabs-three' : ''}`}>
          <button className={mode === 'login' ? 'active' : ''} type="button" onClick={() => setMode('login')}>會員登入</button>
          <button className={mode === 'register' ? 'active' : ''} type="button" onClick={() => setMode('register')}>免費註冊</button>
          {smsEnabled && (
            <button className={isSms ? 'active' : ''} type="button" onClick={() => setMode('sms')}>手機登入</button>
          )}
        </div>
        {isSms ? (
          <SmsLoginForm onAuthenticated={onAuthenticated} notify={notify} onCancel={() => setMode('login')} />
        ) : (
        <>
        {lineEnabled && (
          <div className="auth-line-block">
            <a className="auth-line-button" href={lineLoginHref}>
              <MessageCircle size={16} /> 使用 LINE 登入
            </a>
            <p className="auth-divider">或使用電子郵件</p>
          </div>
        )}
        <form className="auth-form" onSubmit={submit}>
          {isRegister && (
            <Field label="會員暱稱">
              <input required minLength="2" maxLength="40" autoComplete="nickname" value={form.displayName}
                onChange={(event) => setForm({ ...form, displayName: event.target.value })} placeholder="輸入暱稱" />
            </Field>
          )}
          <Field label="電子郵件">
            <input required type="email" autoComplete="email" value={form.email}
              onChange={(event) => setForm({ ...form, email: event.target.value })} placeholder="name@example.com" />
          </Field>
          <Field label="密碼" hint={isRegister ? '至少 10 個字元，請勿使用其他網站相同的密碼。' : undefined}>
            <input required type="password" minLength="10" autoComplete={isRegister ? 'new-password' : 'current-password'}
              value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })}
              placeholder={isRegister ? '至少 10 個字元' : '輸入密碼'} />
          </Field>
          {isRegister && (
            <Field label="推薦碼（選填）">
              <input maxLength="12" value={form.referralCode}
                onChange={(event) => setForm({ ...form, referralCode: event.target.value.toUpperCase() })}
                placeholder="好友推薦碼" />
            </Field>
          )}
          <p className="auth-note">
            <ShieldCheck size={14} />
            <span>登入即表示同意<a href="/terms">會員服務條款</a>與<a href="/privacy">隱私權政策</a>。</span>
          </p>
          <button className="ktj-button ktj-button-gold ktj-button-block" type="submit" disabled={busy}>
            {busy ? '請稍候…' : isRegister ? '建立會員帳號' : '登入遊戲平台'} <ArrowRight size={16} />
          </button>
        </form>
        </>
        )}
        <div className="auth-footer-links">
          <a href={officialUrl}>回官方網站</a>
          <a href="/terms">服務條款</a>
          <a href="/privacy">隱私權政策</a>
        </div>
      </div>
    </div>
  )
}

function LobbyView({ games, providerGames, gameConfig, site, loading, userName, onOpenGame, onOpenProviderGame, onNavigate }) {
  const [category, setCategory] = useState('全部')
  const [keyword, setKeyword] = useState('')
  const [gameType, setGameType] = useState('全部')
  const [providerSearch, setProviderSearch] = useState('')
  const [providerPage, setProviderPage] = useState(1)

  const filtered = useMemo(() => games.filter((game) => (
    (category === '全部' || game.category === category)
    && (!keyword || `${game.name} ${game.provider}`.toLowerCase().includes(keyword.trim().toLowerCase()))
  )), [games, category, keyword])

  const gameTypes = useMemo(() => ['全部', ...new Set(providerGames.map((game) => game.gameType))], [providerGames])
  const filteredProviders = useMemo(() => providerGames.filter((game) => (
    (gameType === '全部' || game.gameType === gameType)
    && `${game.name} ${game.nameZh || ''} ${game.providerId}`.toLowerCase().includes(providerSearch.trim().toLowerCase())
  )), [providerGames, providerSearch, gameType])
  const providerTotalPages = Math.max(1, Math.ceil(filteredProviders.length / providerPageSize))
  const providerPageGames = filteredProviders.slice((providerPage - 1) * providerPageSize, providerPage * providerPageSize)

  return (
    <div className="player-width lobby">
      <section className="lobby-hero">
        <div>
          <span className="lobby-eyebrow">WELCOME BACK</span>
          <h1>{userName}，今天想玩哪一款？</h1>
          <p>{site.settings.announcement || '選擇分類或搜尋遊戲名稱，立即進入遊戲。'}</p>
        </div>
        <div className="lobby-hero-actions">
          <button className="ktj-button ktj-button-gold" type="button" onClick={() => onNavigate('wallet')}>
            <Coins size={16} /> 點數儲值
          </button>
          <button className="ktj-button ktj-button-ghost" type="button" onClick={() => onNavigate('referrals')}>
            <Gift size={16} /> 推薦好友
          </button>
        </div>
      </section>

      {site.banners.length > 0 && (
        <section className="lobby-announcements" aria-label="活動公告">
          <Ticket size={16} />
          <div>
            <strong>活動公告</strong>
            <ul>
              {site.banners.slice(0, 3).map((banner) => (
                <li key={banner.id}><span>{banner.title}</span>{banner.subtitle && <small>{banner.subtitle}</small>}</li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {providerGames.length > 0 && (
        <section className="lobby-providers">
          <div className="lobby-section-head">
            <div>
              <span className="lobby-eyebrow">LIVE GAME PROVIDERS</span>
              <h2>合作廠商遊戲</h2>
            </div>
            <span>
              {filteredProviders.length.toLocaleString('zh-TW')} 款
              {gameConfig?.walletMode === 'SEAMLESS' ? ' · 免轉錢包' : ' · 需轉入遊戲錢包'}
            </span>
          </div>
          <div className="lobby-toolbar">
            <div className="lobby-categories" role="tablist" aria-label="遊戲類型">
              {gameTypes.map((type) => (
                <button
                  type="button"
                  role="tab"
                  key={type}
                  aria-selected={gameType === type}
                  className={gameType === type ? 'active' : ''}
                  onClick={() => { setGameType(type); setProviderPage(1) }}
                >
                  {type === '全部' ? '全部' : gameTypeLabel(type)}
                </button>
              ))}
            </div>
            <label className="lobby-search">
              <Search size={15} />
              <input
                type="search"
                value={providerSearch}
                onChange={(event) => { setProviderSearch(event.target.value); setProviderPage(1) }}
                placeholder="搜尋遊戲或廠商"
                aria-label="搜尋供應商遊戲"
              />
            </label>
          </div>
          {filteredProviders.length === 0 ? (
            <p className="lobby-note">找不到符合條件的廠商遊戲，請調整搜尋條件。</p>
          ) : (
            <div className="game-grid">
              {providerPageGames.map((game) => (
                <article className="game-card" key={game.gameCode}>
                  <button
                    className="game-card-art"
                    type="button"
                    onClick={() => onOpenProviderGame(game)}
                    aria-label={`開始遊玩 ${game.nameZh || game.name}`}
                  >
                    {game.thumbnailUrl
                      ? <img src={game.thumbnailUrl} alt="" loading="lazy" />
                      : <span className="game-card-placeholder"><Gamepad2 size={30} /></span>}
                    <span className="game-card-play"><ArrowUpRight size={15} /> 開始遊戲</span>
                  </button>
                  <div className="game-card-copy">
                    <strong>{game.nameZh || game.name}</strong>
                    <span>{game.providerId} · {gameTypeLabel(game.gameType)}</span>
                  </div>
                </article>
              ))}
            </div>
          )}
          {filteredProviders.length > providerPageSize && (
            <nav className="lobby-pagination" aria-label="供應商遊戲頁次">
              <button type="button" disabled={providerPage === 1} onClick={() => setProviderPage((current) => current - 1)}>上一頁</button>
              <span>第 {providerPage} / {providerTotalPages} 頁</span>
              <button type="button" disabled={providerPage === providerTotalPages} onClick={() => setProviderPage((current) => current + 1)}>下一頁</button>
            </nav>
          )}
        </section>
      )}

      <h2 className="lobby-section-title">站內精選</h2>

      <div className="lobby-toolbar">
        <div className="lobby-categories" role="tablist" aria-label="遊戲分類">
          {['全部', ...site.categories].map((name) => (
            <button
              type="button"
              role="tab"
              key={name}
              aria-selected={category === name}
              className={category === name ? 'active' : ''}
              onClick={() => setCategory(name)}
            >
              {name}
            </button>
          ))}
        </div>
        <label className="lobby-search">
          <Search size={15} />
          <input type="search" value={keyword} onChange={(event) => setKeyword(event.target.value)} placeholder="搜尋遊戲名稱" aria-label="搜尋遊戲名稱" />
        </label>
      </div>

      {loading ? (
        <div className="lobby-loading"><Spinner /></div>
      ) : games.length === 0 ? (
        providerGames.length > 0 ? (
          <p className="lobby-note">站內展示遊戲尚未上架，可先從上方合作廠商遊戲開始。</p>
        ) : (
          <EmptyState
            icon={<Gamepad2 size={30} />}
            title="遊戲大廳尚無上架遊戲"
            description="管理員可登入後台「遊戲目錄」新增遊戲並上架，或在 PGA 供應商完成設定後由後台同步遊戲目錄。"
          />
        )
      ) : filtered.length === 0 ? (
        <EmptyState icon={<Gamepad2 size={30} />} title="找不到符合條件的遊戲" description="請嘗試其他分類或關鍵字。" />
      ) : (
        <div className="game-grid">
          {filtered.map((game) => (
            <article className="game-card" key={game.id}>
              <button className="game-card-art" type="button" onClick={() => onOpenGame(game)} aria-label={`開始遊玩 ${game.name}`}>
                {game.artwork
                  ? <img src={game.artwork} alt="" loading="lazy" />
                  : <span className="game-card-placeholder"><Gamepad2 size={30} /></span>}
                <span className="game-card-play"><ArrowUpRight size={15} /> 開始遊戲</span>
              </button>
              <div className="game-card-copy">
                <strong>{game.name}</strong>
                <span>{game.category}{game.provider ? ` · ${game.provider}` : ''}</span>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}

function GameDialog({ game, user, onClose, onBalanceChange, notify }) {
  const [wallet, setWallet] = useState(null)
  const [config, setConfig] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [selectedPoints, setSelectedPoints] = useState(null)

  const loadWallet = useCallback(async () => {
    try {
      const data = await api('/api/game/wallet')
      setWallet(data)
    } catch (error) {
      setWallet({ error: error.message, balances: [] })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    api('/api/game/config')
      .then((data) => {
        setConfig(data)
        if (data.walletMode === 'SEAMLESS') setLoading(false)
        else loadWallet()
      })
      .catch(() => loadWallet())
  }, [loadWallet])

  const currency = config?.currency || 'NTD'
  // 費率由後台「系統設定 → 點數匯率」維護（/api/game/config）；抓不到設定時以預設 1:100 顯示。
  const rate = config?.pointsPerCurrency || 100
  const seamless = config?.walletMode === 'SEAMLESS'
  const points = selectedPoints ?? Math.min(rate * 10, user.points)
  const gameBalance = Number(wallet?.balances?.[0]?.balance || 0)
  const presets = [1, 5, 10, 50].map((amount) => amount * rate).filter((value) => value <= user.points)
  const error = wallet?.error

  async function transferIn() {
    if (points <= 0) return
    setBusy(true)
    try {
      const { order } = await api('/api/game/wallet/deposit', {
        method: 'POST',
        body: JSON.stringify({ points, requestId: newRequestId() }),
      })
      await onBalanceChange()
      notify(`已轉入 ${order.amount} ${order.currency} 至遊戲錢包`)
      await loadWallet()
    } catch (transferError) {
      notify(transferError.message)
    } finally {
      setBusy(false)
    }
  }

  async function transferOut() {
    setBusy(true)
    try {
      const { order } = await api('/api/game/wallet/withdraw', {
        method: 'POST',
        body: JSON.stringify({ all: true, requestId: newRequestId() }),
      })
      await onBalanceChange()
      notify(`已從遊戲錢包轉回 ${formatPoints(order.points)} 點`)
      await loadWallet()
    } catch (transferError) {
      notify(transferError.message)
    } finally {
      setBusy(false)
    }
  }

  async function startGame() {
    const popup = window.open('about:blank', '_blank')
    setBusy(true)
    try {
      const data = await api('/api/game/launch', {
        method: 'POST',
        body: JSON.stringify({ gameCode: game.gameCode }),
      })
      if (data.launchType === 'sdk') {
        popup?.close()
        notify('這款遊戲需要 SDK 模式，目前尚未支援。')
        return
      }
      if (popup) {
        popup.opener = null
        popup.location.href = data.gameUrl
      } else {
        window.location.href = data.gameUrl
      }
    } catch (launchError) {
      popup?.close()
      notify(launchErrorMessage(launchError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog title={game.nameZh || game.name} eyebrow="GAME PROVIDER" onClose={onClose}>
      <p className="game-dialog-meta">{game.providerId} · {gameTypeLabel(game.gameType)}</p>
      <div className="game-wallet-summary">
        <div><span>站內點數</span><strong>{formatPoints(user.points)}</strong></div>
        {!seamless && (
          <div><span>遊戲錢包（{currency}）</span><strong>{loading ? '…' : gameBalance.toFixed(2)}</strong></div>
        )}
      </div>
      {seamless ? (
        <>
          <p className="card-note">免轉錢包：下注與派彩直接由站內點數扣款／入帳（{rate} 點 = 1 {currency}）。</p>
          <button className="ktj-button ktj-button-gold ktj-button-block" type="button" onClick={startGame} disabled={busy}>
            {busy ? '開啟中…' : '開始遊戲'} <ArrowRight size={16} />
          </button>
        </>
      ) : error ? (
        <p className="card-note">{error}</p>
      ) : loading ? (
        <p className="card-note">正在讀取遊戲錢包…</p>
      ) : gameBalance > 0 ? (
        <div className="game-actions">
          <button className="ktj-button ktj-button-gold ktj-button-block" type="button" onClick={startGame} disabled={busy}>
            {busy ? '開啟中…' : '開始遊戲'} <ArrowRight size={16} />
          </button>
          <button className="ktj-button ktj-button-outline ktj-button-block" type="button" onClick={transferOut} disabled={busy}>
            遊戲錢包全部轉回點數
          </button>
        </div>
      ) : (
        <div className="game-transfer-panel">
          <p className="card-note">開始前請先將站內點數轉入遊戲錢包（{rate} 點 = 1 {currency}），未使用的額度可隨時轉回。</p>
          <div className="pack-list">
            {presets.map((value) => (
              <button
                type="button"
                className={`pack-row ${points === value ? 'active' : ''}`}
                key={value}
                onClick={() => setSelectedPoints(value)}
                disabled={busy}
              >
                <span className="pack-icon"><Coins size={18} /></span>
                <span className="pack-copy"><strong>{formatPoints(value)} 點</strong><small>{value / rate} {currency}</small></span>
              </button>
            ))}
            <button
              type="button"
              className={`pack-row ${points === user.points ? 'active' : ''}`}
              onClick={() => setSelectedPoints(user.points)}
              disabled={busy || user.points <= 0}
            >
              <span className="pack-icon"><Coins size={18} /></span>
              <span className="pack-copy"><strong>全部轉入</strong><small>{formatPoints(user.points)} 點</small></span>
            </button>
          </div>
          <button className="ktj-button ktj-button-gold ktj-button-block" type="button" onClick={transferIn} disabled={busy || points <= 0}>
            {busy ? '處理中…' : `轉入 ${formatPoints(points)} 點`}
          </button>
        </div>
      )}
    </Dialog>
  )
}

function WalletView({ user, notify, onBalanceChange, returnInfo }) {
  const [entries, setEntries] = useState([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [gameWallet, setGameWallet] = useState(null)
  const [gameBusy, setGameBusy] = useState(false)
  const [gash, setGash] = useState(null)
  const [gashOrder, setGashOrder] = useState(null)
  const isDevelopment = import.meta.env.DEV

  const loadWallet = useCallback(() => {
    setLoading(true)
    api('/api/wallet')
      .then(({ entries: rows }) => setEntries(rows))
      .catch((error) => notify(error.message))
      .finally(() => setLoading(false))
    api('/api/game/wallet').then(setGameWallet).catch(() => setGameWallet(null))
  }, [notify])

  useEffect(() => { loadWallet() }, [loadWallet])

  // GASH 儲值是否開放由伺服器決定（未填入交易密碼／金鑰時 configured=false）。
  useEffect(() => {
    let active = true
    api('/api/payment/gash/config')
      .then((config) => { if (active) setGash(config) })
      .catch(() => { if (active) setGash({ configured: false }) })
    return () => { active = false }
  }, [])

  const gameBalance = Number(gameWallet?.balances?.[0]?.balance || 0)

  async function withdrawGameWallet() {
    setGameBusy(true)
    try {
      const { order } = await api('/api/game/wallet/withdraw', {
        method: 'POST',
        body: JSON.stringify({ all: true, requestId: newRequestId() }),
      })
      await onBalanceChange()
      notify(`已從遊戲錢包轉回 ${formatPoints(order.points)} 點`)
      const [latest, ledger] = await Promise.all([
        api('/api/game/wallet').catch(() => null),
        api('/api/wallet'),
      ])
      if (latest) setGameWallet(latest)
      setEntries(ledger.entries)
    } catch (error) {
      notify(error.message)
    } finally {
      setGameBusy(false)
    }
  }

  async function topup(amount) {
    setBusy(true)
    try {
      await api('/api/wallet/test-topup', { method: 'POST', body: JSON.stringify({ amount }) })
      await onBalanceChange()
      loadWallet()
      notify(`測試點數已加入：${formatPoints(amount)} 點`)
    } catch (error) {
      notify(error.message)
    } finally {
      setBusy(false)
    }
  }

  // 建立 GASH 訂單後導向伺服器產生的表單頁，由該頁把 ERQC 電文 POST 給 GPS order.aspx。
  async function gashCheckout(amount) {
    setBusy(true)
    try {
      const { order, checkoutUrl } = await api('/api/payment/gash/orders', {
        method: 'POST',
        body: JSON.stringify({ amount }),
      })
      setGashOrder(order)
      window.location.assign(checkoutUrl)
    } catch (error) {
      notify(error.message)
      setBusy(false)
    }
  }

  // 交易未即時回傳時可手動查單（伺服器會呼叫 checkorder.asmx）。
  async function queryGashOrder(orderId) {
    if (!orderId) return
    setBusy(true)
    try {
      const { order } = await api(`/api/payment/gash/orders/${encodeURIComponent(orderId)}`)
      setGashOrder(order)
      if (order.status === 'SUCCESS') {
        await onBalanceChange()
        loadWallet()
        notify('GASH 儲值已入帳。')
      } else if (order.status === 'PENDING') {
        notify('付款結果尚未確認，系統每 10 分鐘會自動查單。')
      } else {
        notify(`交易狀態：${order.status}`)
      }
    } catch (error) {
      notify(error.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="player-width view-stack">
      <header className="view-heading">
        <div>
          <span className="lobby-eyebrow">MY WALLET</span>
          <h1>我的錢包</h1>
          <p>查詢遊戲點數餘額與最近的點數異動紀錄。</p>
        </div>
      </header>

      <section className="balance-card">
        <span>目前遊戲點數</span>
        <strong><Coins size={26} /> {formatPoints(user.points)}</strong>
        <small>點數僅供平台內遊玩，不可兌現、轉讓或交易</small>
      </section>

      {gameWallet && gameBalance > 0 && (
        <section className="game-wallet-strip">
          <span>
            <small>遊戲錢包</small>
            <strong>{gameBalance.toFixed(2)} {gameWallet.currency || 'TWD'}</strong>
          </span>
          <button className="ktj-button ktj-button-outline ktj-button-small" type="button" onClick={withdrawGameWallet} disabled={gameBusy}>
            {gameBusy ? '轉回中…' : '全部轉回點數'}
          </button>
        </section>
      )}

      <div className="wallet-grid">
        <section className="player-card">
          <h2>點數儲值</h2>
          {gash?.configured ? (
            <>
              <p className="card-note">
                使用 GASH POINT 付款（信用卡、超商代碼、點數卡等）；1 TWD = {formatPoints(gash.pointsPerTwd)} 點。
              </p>
              <div className="pack-list">
                {gashPacks
                  .filter((amount) => amount >= (gash.minAmount || 0) && amount <= (gash.maxAmount || Number.MAX_SAFE_INTEGER))
                  .map((amount, index) => (
                    <button className="pack-row" type="button" key={amount} onClick={() => gashCheckout(amount)} disabled={busy}>
                      <span className="pack-icon"><Coins size={18} /></span>
                      <span className="pack-copy">
                        <strong>NT$ {formatPoints(amount)}</strong>
                        <small>
                          {formatPoints(Math.floor(amount * gash.pointsPerTwd))} 點{index === 1 ? ' · 人氣方案' : ''}
                        </small>
                      </span>
                      <ArrowRight size={16} />
                    </button>
                  ))}
              </div>
              <p className="card-note">
                付款完成後會自動回到錢包；若顯示「未確認」，系統每 10 分鐘會自動查單後補入點數。
              </p>
              <div className="wallet-actions">
                <button
                  className="ktj-button ktj-button-outline ktj-button-small"
                  type="button"
                  onClick={() => queryGashOrder(gashOrder?.orderId || returnInfo?.orderId)}
                  disabled={busy || !(gashOrder?.orderId || returnInfo?.orderId)}
                >
                  {busy ? '查詢中…' : '查詢交易結果'}
                </button>
                {gashOrder && (
                  <span className="wallet-order-note">
                    最近訂單 {gashOrder.orderId}：{gashStatusLabel(gashOrder.status)}
                  </span>
                )}
              </div>
            </>
          ) : (
            <>
              <p className="card-note">
                {isDevelopment
                  ? '這是開發環境的測試儲值，不會收款；GASH 金流設定完成後會自動改為線上儲值。'
                  : '線上儲值尚未開通，請聯繫客服。'}
              </p>
              <div className="pack-list">
                {packs.map((amount, index) => (
                  <button className="pack-row" type="button" key={amount} onClick={() => topup(amount)} disabled={busy || !isDevelopment}>
                    <span className="pack-icon"><Coins size={18} /></span>
                    <span className="pack-copy">
                      <strong>{formatPoints(amount)} 點</strong>
                      <small>{index === 1 ? '人氣方案' : '測試儲值'}</small>
                    </span>
                    <ArrowRight size={16} />
                  </button>
                ))}
              </div>
              {!isDevelopment && <p className="card-note">正式環境停用測試儲值 API。</p>}
            </>
          )}
        </section>

        <section className="player-card">
          <h2>點數紀錄</h2>
          {loading ? <Spinner /> : entries.length === 0 ? (
            <p className="card-note">目前還沒有點數異動紀錄。</p>
          ) : (
            <ul className="ledger">
              {entries.map((entry) => (
                <li key={entry.id}>
                  <span className={`ledger-icon ${entry.amount < 0 ? 'negative' : ''}`}>
                    {entry.amount < 0 ? <ArrowDownRight size={15} /> : <ArrowUpRight size={15} />}
                  </span>
                  <span className="ledger-copy">
                    <strong>{entry.description}</strong>
                    <small>{formatDateTime(entry.createdAt)}</small>
                  </span>
                  <span className={entry.amount < 0 ? 'amount-negative' : 'amount-positive'}>
                    {entry.amount > 0 ? '+' : ''}{formatPoints(entry.amount)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}

function ReferralView({ user, notify }) {
  const [referrals, setReferrals] = useState([])
  const [loading, setLoading] = useState(true)
  const shareLink = `${window.location.origin}/?ref=${encodeURIComponent(user.referralCode)}`

  useEffect(() => {
    api('/api/referrals')
      .then(({ referrals: rows }) => setReferrals(rows))
      .catch((error) => notify(error.message))
      .finally(() => setLoading(false))
  }, [notify])

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(shareLink)
      notify('推薦連結已複製')
    } catch {
      notify('無法複製連結，請手動選取。')
    }
  }

  return (
    <div className="player-width view-stack">
      <header className="view-heading">
        <div>
          <span className="lobby-eyebrow">INVITE FRIENDS</span>
          <h1>推薦好友</h1>
          <p>分享專屬連結，好友註冊後會自動建立推薦關係。</p>
        </div>
      </header>

      <section className="referral-card">
        <div className="referral-gift"><Gift size={24} /></div>
        <h2>好朋友一起來尋寶</h2>
        <p>推薦獎勵規則與點數回饋尚待平台正式公告；目前僅追蹤推薦關係。</p>
        <div className="referral-code">
          <span>我的推薦碼</span>
          <strong>{user.referralCode}</strong>
          <button className="ktj-button ktj-button-navy" type="button" onClick={copyLink}>
            <Copy size={14} /> 複製連結
          </button>
        </div>
        <p className="referral-link">{shareLink}</p>
      </section>

      <section className="player-card">
        <h2>推薦註冊紀錄 <small>{referrals.length} 位</small></h2>
        {loading ? <Spinner /> : referrals.length === 0 ? (
          <p className="card-note">分享你的連結，好友註冊後會顯示於此。</p>
        ) : (
          <ul className="referral-list">
            {referrals.map((referral, index) => (
              <li key={`${referral.displayName}-${index}`}>
                <span className="referral-avatar">{referral.displayName.slice(0, 1)}</span>
                <span className="referral-copy">
                  <strong>{referral.displayName}</strong>
                  <small>{formatDateTime(referral.createdAt)}</small>
                </span>
                <span className="ktj-pill ktj-pill-warn">獎勵規則待公告</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

function ProfileView({ user, site, notify, onUserChange, onLogout, onNavigate }) {
  const [profileName, setProfileName] = useState(user.displayName)
  const [password, setPassword] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' })
  const [busy, setBusy] = useState(false)
  // 手機綁定：輸入門號 → 收驗證碼 → 確認（與簡訊登入同一套驗證碼機制）
  const [phoneForm, setPhoneForm] = useState({ phone: '', code: '' })
  const [phoneStage, setPhoneStage] = useState('idle')
  const [cooldown, setCooldown] = useState(0)
  const [confirmUnbind, setConfirmUnbind] = useState(false)
  // 後台「系統設定 → 手機綁定獎勵」：綁定成功後自動派點、升 VIP，文案同步顯示。
  const bindReward = site?.settings?.phoneBind || { bonusEnabled: false, bonusPoints: 0, vipLevel: 0 }
  const bindPerks = [
    bindReward.bonusEnabled && Number(bindReward.bonusPoints) > 0 ? `贈 ${formatPoints(bindReward.bonusPoints)} 點` : '',
    Number(bindReward.vipLevel) > 0 ? `升 ${vipLevelName(bindReward.vipLevel)}` : '',
  ].filter(Boolean)
  const bindPerkText = bindPerks.length ? `綁定後自動${bindPerks.join('、')}` : ''
  const currentVip = user.vipLabel || vipLevelName(user.vipLevel)

  useEffect(() => {
    if (!cooldown) return undefined
    const timer = window.setInterval(() => setCooldown((value) => (value > 0 ? value - 1 : 0)), 1000)
    return () => window.clearInterval(timer)
  }, [cooldown])

  async function requestPhoneCode() {
    setBusy(true)
    try {
      const result = await api('/api/me/phone/request', {
        method: 'POST',
        body: JSON.stringify({ phone: phoneForm.phone }),
      })
      setPhoneStage('code')
      setCooldown(60)
      notify(result.devCode ? `驗證碼已發送（測試碼 ${result.devCode}）` : '驗證碼已發送，請查看簡訊。')
    } catch (error) {
      notify(error.message)
    } finally {
      setBusy(false)
    }
  }

  async function submitPhone(event) {
    event.preventDefault()
    if (phoneStage !== 'code') {
      await requestPhoneCode()
      return
    }
    setBusy(true)
    try {
      const { user: updated, reward } = await api('/api/me/phone/verify', {
        method: 'POST',
        body: JSON.stringify({ phone: phoneForm.phone, code: phoneForm.code }),
      })
      onUserChange(updated)
      setPhoneStage('idle')
      setPhoneForm({ phone: '', code: '' })
      const earned = [
        reward?.pointsAwarded > 0 ? `獲得 ${formatPoints(reward.pointsAwarded)} 點` : '',
        reward?.vipUpgraded ? `升級 ${reward.vipLabel}` : '',
      ].filter(Boolean)
      notify(earned.length ? `手機綁定完成，${earned.join('、')}！` : '手機綁定完成，已可使用手機驗證碼登入。')
    } catch (error) {
      notify(error.message)
    } finally {
      setBusy(false)
    }
  }

  async function unbindPhone() {
    setBusy(true)
    try {
      const { user: updated } = await api('/api/me/phone', { method: 'DELETE' })
      onUserChange(updated)
      setConfirmUnbind(false)
      notify('已解除手機綁定。')
    } catch (error) {
      notify(error.message)
    } finally {
      setBusy(false)
    }
  }

  async function saveName(event) {
    event.preventDefault()
    setBusy(true)
    try {
      const { user: updated } = await api('/api/me', { method: 'PATCH', body: JSON.stringify({ displayName: profileName }) })
      onUserChange(updated)
      notify('會員暱稱已更新')
    } catch (error) {
      notify(error.message)
    } finally {
      setBusy(false)
    }
  }

  async function changePassword(event) {
    event.preventDefault()
    if (password.newPassword !== password.confirmPassword) {
      notify('兩次輸入的新密碼不一致。')
      return
    }
    setBusy(true)
    try {
      await api('/api/auth/password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: password.currentPassword, newPassword: password.newPassword }),
      })
      setPassword({ currentPassword: '', newPassword: '', confirmPassword: '' })
      notify('密碼已更新，其他裝置的登入狀態已失效。')
    } catch (error) {
      notify(error.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="player-width view-stack">
      <header className="view-heading">
        <div>
          <span className="lobby-eyebrow">MEMBER CENTER</span>
          <h1>會員中心</h1>
          <p>管理會員資料、密碼與 VIP 權益。</p>
        </div>
      </header>

      <div className="wallet-grid">
        <section className="player-card">
          <div className="profile-summary">
            <span className="profile-avatar">{user.displayName.slice(0, 1)}</span>
            <div>
              <strong>{user.displayName}</strong>
              {/* 以 LINE 登入建立的帳號沒有使用者知道的信箱，改顯示登入方式。 */}
              <span>{user.lineLinked ? '以 LINE 登入' : user.email}</span>
            </div>
          </div>
          <dl className="profile-facts">
            <div><dt>會員編號</dt><dd>#{user.id}</dd></div>
            <div><dt>推薦碼</dt><dd>{user.referralCode}</dd></div>
            <div><dt>點數餘額</dt><dd>{formatPoints(user.points)} 點</dd></div>
            <div><dt>VIP 等級</dt><dd>{currentVip}</dd></div>
            <div><dt>登入用手機</dt><dd>{user.phoneBound ? user.phoneMasked : '未綁定'}</dd></div>
            <div><dt>加入時間</dt><dd>{formatDateTime(user.createdAt)}</dd></div>
          </dl>
          <div className="profile-buttons">
            <button className="ktj-button ktj-button-gold" type="button" onClick={() => onNavigate('wallet')}>
              <Coins size={15} /> 前往錢包
            </button>
            <button className="ktj-button ktj-button-danger" type="button" onClick={onLogout}>
              <LogOut size={15} /> 登出帳號
            </button>
          </div>
        </section>

        <section className="player-card vip-card">
          <span className="ktj-pill ktj-pill-warn"><Crown size={12} /> 目前等級 {currentVip}</span>
          <h2>VIP 會員權益</h2>
          <p className="card-note">
            新註冊會員為 VIP1；{bindPerkText ? `${bindPerkText}，` : '綁定手機門號可升級 VIP，'}
            首儲後即保有 VIP3 以上等級。完整門檻、福利與時效請參考官方網站 VIP 說明。
          </p>
          <a className="ktj-button ktj-button-outline" href={`${officialUrl}/?page=vip`} target="_blank" rel="noreferrer">
            查看 VIP 說明 <ArrowRight size={14} />
          </a>
        </section>

        <section className="player-card">
          <h2>修改會員暱稱</h2>
          <form className="profile-form" onSubmit={saveName}>
            <Field label="會員暱稱">
              <input required minLength="2" maxLength="40" value={profileName} onChange={(event) => setProfileName(event.target.value)} />
            </Field>
            <button className="ktj-button ktj-button-navy" type="submit" disabled={busy}>儲存暱稱</button>
          </form>
        </section>

        <section className="player-card">
          <h2>手機綁定</h2>
          {user.phoneBound ? (
            <>
              <p className="card-note">
                已綁定 {user.phoneMasked}，可用「手機登入」收驗證碼登入。
              </p>
              {confirmUnbind ? (
                <div className="phone-bind-actions">
                  <button className="ktj-button ktj-button-danger ktj-button-small" type="button" onClick={unbindPhone} disabled={busy}>
                    {busy ? '處理中…' : '確定解除綁定'}
                  </button>
                  <button className="ktj-button ktj-button-outline ktj-button-small" type="button" onClick={() => setConfirmUnbind(false)} disabled={busy}>
                    取消
                  </button>
                </div>
              ) : (
                <button className="ktj-button ktj-button-outline" type="button" onClick={() => setConfirmUnbind(true)} disabled={busy}>
                  解除綁定
                </button>
              )}
            </>
          ) : (
            <form className="profile-form" onSubmit={submitPhone}>
              <Field label="手機號碼" hint={`綁定後可用手機驗證碼登入${bindPerkText ? `，並${bindPerkText.replace('綁定後自動', '自動')}` : ''}。`}>
                <input
                  required
                  inputMode="numeric"
                  autoComplete="tel"
                  maxLength="14"
                  value={phoneForm.phone}
                  onChange={(event) => setPhoneForm({ ...phoneForm, phone: event.target.value })}
                  placeholder="0912345678"
                  disabled={phoneStage === 'code' || busy}
                />
              </Field>
              {phoneStage === 'code' && (
                <Field label="驗證碼" hint="簡訊 5 分鐘內有效，請輸入 6 位數驗證碼。">
                  <div className="phone-code-row">
                    <input
                      required
                      inputMode="numeric"
                      maxLength="6"
                      value={phoneForm.code}
                      onChange={(event) => setPhoneForm({ ...phoneForm, code: event.target.value.replace(/\D/g, '') })}
                      placeholder="6 位數"
                    />
                    <button className="ktj-button ktj-button-outline ktj-button-small" type="button" onClick={requestPhoneCode} disabled={busy || cooldown > 0}>
                      {cooldown > 0 ? `${cooldown}s` : '重新發送'}
                    </button>
                  </div>
                </Field>
              )}
              {phoneStage === 'code' ? (
                <div className="phone-bind-actions">
                  <button className="ktj-button ktj-button-navy" type="submit" disabled={busy || phoneForm.code.length !== 6}>
                    {busy ? '確認中…' : '完成綁定'}
                  </button>
                  <button className="ktj-button ktj-button-outline ktj-button-small" type="button" onClick={() => { setPhoneStage('idle'); setPhoneForm({ phone: '', code: '' }) }} disabled={busy}>
                    變更號碼
                  </button>
                </div>
              ) : (
                <button className="ktj-button ktj-button-navy" type="submit" disabled={busy}>
                  {busy ? '發送中…' : '發送驗證碼'}
                </button>
              )}
            </form>
          )}
        </section>

        <section className="player-card">
          <h2>變更密碼</h2>
          <form className="profile-form" onSubmit={changePassword}>
            <Field label="目前密碼">
              <input required type="password" autoComplete="current-password" value={password.currentPassword}
                onChange={(event) => setPassword({ ...password, currentPassword: event.target.value })} />
            </Field>
            <Field label="新密碼" hint="至少 10 個字元。">
              <input required type="password" minLength="10" autoComplete="new-password" value={password.newPassword}
                onChange={(event) => setPassword({ ...password, newPassword: event.target.value })} />
            </Field>
            <Field label="確認新密碼">
              <input required type="password" minLength="10" autoComplete="new-password" value={password.confirmPassword}
                onChange={(event) => setPassword({ ...password, confirmPassword: event.target.value })} />
            </Field>
            <button className="ktj-button ktj-button-navy" type="submit" disabled={busy}>更新密碼</button>
          </form>
        </section>
      </div>
    </div>
  )
}

// 聊天頻道：前台公共聊天室（每 5 秒輪詢；官方廣播以不同樣式顯示）。
function ChatView({ user, notify }) {
  const [messages, setMessages] = useState([])
  const [chatState, setChatState] = useState({ enabled: true, mutedUntil: '', mutedReason: '' })
  const [draft, setDraft] = useState('')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const listRef = useRef(null)

  const loadMessages = useCallback(async ({ silent = false } = {}) => {
    try {
      const data = await api('/api/chat/messages')
      setMessages(data.messages || [])
      setChatState(data.chat || { enabled: true, mutedUntil: '', mutedReason: '' })
    } catch (error) {
      if (!silent) notify(error.message)
    } finally {
      if (!silent) setLoading(false)
    }
  }, [notify])

  useEffect(() => {
    loadMessages()
    const timer = window.setInterval(() => loadMessages({ silent: true }), 5000)
    return () => window.clearInterval(timer)
  }, [loadMessages])

  useEffect(() => {
    const node = listRef.current
    if (node) node.scrollTop = node.scrollHeight
  }, [messages.length])

  const muted = Boolean(chatState.mutedUntil)

  async function send(event) {
    event.preventDefault()
    const content = draft.trim()
    if (!content || sending) return
    setSending(true)
    try {
      const { message } = await api('/api/chat/messages', { method: 'POST', body: JSON.stringify({ content }) })
      setDraft('')
      setMessages((current) => [...current.slice(-99), message])
      loadMessages({ silent: true })
    } catch (error) {
      notify(error.message)
      if (error.status === 403 || error.status === 429) loadMessages({ silent: true })
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="view-stack">
      <div className="view-heading">
        <h1>聊天頻道</h1>
        <p>公共聊天室：遊戲討論與官方活動廣播。請勿張貼廣告或個資，違規將被禁言。</p>
      </div>
      <section className="chat-card">
        {!loading && messages.length === 0 ? (
          <EmptyState icon={<MessageCircle size={26} />} title="還沒有人說話" description="成為第一個在聊天頻道打招呼的玩家吧。" />
        ) : (
          <div className="chat-list" ref={listRef}>
            {messages.map((message) => (
              <div
                key={message.id}
                className={`chat-message ${message.kind === 'broadcast' ? 'broadcast' : ''} ${message.userId === user.id ? 'own' : ''}`}
              >
                {message.kind === 'broadcast' ? (
                  <span className="chat-badge"><Megaphone size={13} /></span>
                ) : (
                  <span className="chat-avatar">{message.userName.slice(0, 1)}</span>
                )}
                <div className="chat-bubble">
                  <div className="chat-meta">
                    <strong>{message.userName}</strong>
                    {message.kind === 'broadcast'
                      ? <span className="chat-vip-tag">官方</span>
                      : (message.userVipLabel && <span className="chat-vip-tag">{message.userVipLabel}</span>)}
                    <small>{formatDateTime(message.createdAt)}</small>
                  </div>
                  <p>{message.content}</p>
                </div>
              </div>
            ))}
          </div>
        )}
        <form className="chat-form" onSubmit={send}>
          <input
            value={draft}
            maxLength={200}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={muted ? '您目前被禁言，暫時無法發言' : '輸入訊息（最多 200 字）…'}
            aria-label="聊天訊息"
            disabled={muted}
          />
          <button className="ktj-button ktj-button-gold" type="submit" disabled={muted || sending || !draft.trim()}>
            <Send size={15} /> 發送
          </button>
        </form>
        {muted && (
          <p className="chat-muted-note">
            禁言至 {formatDateTime(chatState.mutedUntil)}{chatState.mutedReason ? `（${chatState.mutedReason}）` : ''}，請遵守聊天頻道規範。
          </p>
        )}
      </section>
    </div>
  )
}

function GameStage({ stage, user, onBack, onLogout }) {
  const { game, launchUrl, notice } = stage

  return (
    <div className="game-stage">
      <header className="stage-header">
        <button className="ktj-button ktj-button-ghost ktj-button-small" type="button" onClick={onBack}>
          <ArrowLeft size={15} /> 返回大廳
        </button>
        <div className="stage-title">
          <strong>{game.name}</strong>
          <span>{game.category}{game.provider ? ` · ${game.provider}` : ''}</span>
        </div>
        <div className="stage-actions">
          <span className="stage-points"><Coins size={14} /> {formatPoints(user.points)}</span>
          <button className="ktj-button ktj-button-ghost ktj-button-small" type="button" onClick={onLogout}>
            <LogOut size={14} /> 登出
          </button>
        </div>
      </header>

      {launchUrl ? (
        <iframe className="stage-frame" src={launchUrl} title={`${game.name} 遊戲畫面`} allow="fullscreen; autoplay" />
      ) : (
        <div className="stage-placeholder">
          <div className="stage-placeholder-card">
            <div className="stage-icon"><Gamepad2 size={30} /></div>
            <h1>{game.name}</h1>
            <p>{notice || '這款遊戲尚未完成供應商串接，暫時無法啟動。'}</p>
            <p className="stage-note">管理員可在後台「遊戲目錄」填入遊戲啟動網址後開放遊玩。</p>
            <button className="ktj-button ktj-button-gold" type="button" onClick={onBack}>
              選擇其他遊戲 <ArrowRight size={15} />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export default App
