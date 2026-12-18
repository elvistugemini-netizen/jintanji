import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Bell,
  BookOpen,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Coins,
  Copy,
  Crown,
  Gamepad2,
  Gem,
  Gift,
  Headphones,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageCircle,
  Search,
  ShieldCheck,
  Sparkles,
  Target,
  Ticket,
  Trophy,
  Users,
  Wrench,
  X,
  Zap,
} from 'lucide-react'
import './App.css'
import {
  activitiesIntro,
  brand,
  featuredCategories,
  gamesPageCopy,
  legalDocuments,
  legalNotice,
  partners,
  serviceInfo,
  siteDisclaimer,
  vipCopy,
  vipNotice,
  vipRows,
} from './content/site.js'
// 法務頁（/privacy、/terms）內容與前台遊戲平台共用，避免兩站條文不同步。
import { legalPages, legalPageMap, legalPageSlugByName, legalPageSlugFromUrl } from '@shared/legal'
// 手機簡訊驗證碼登入表單（與前台共用）。
import SmsLoginForm from '@shared/SmsLoginForm'

// 官網負責品牌介紹與導流：會員功能在「前台遊戲平台」，營運管理在「後台管理系統」。
const playerBase = import.meta.env.VITE_PLAYER_URL || 'http://localhost:5174'
const adminBase = import.meta.env.VITE_ADMIN_URL || 'http://localhost:5175'
const goTo = (url) => { window.location.href = url }

const categoryInfo = [
  { name: '全部', image: '' },
  { name: '公道伯', image: '/assets/category-gongdaobo.png' },
  { name: '捕魚', image: '' },
  { name: '電子', image: '/assets/category-slots.png' },
  { name: '棋牌', image: '/assets/category-cards.png' },
  { name: '街機', image: '/assets/category-arcade.png' },
  { name: '新品', image: '' },
]
// 精選遊戲頁的頁籤與設計稿一致：全部／公道伯／電子／棋牌／街機。
const wallCategories = ['全部', '公道伯', '電子', '棋牌', '街機']
const platformNavigation = [
  { id: 'lobby', label: '遊戲大廳', icon: Gamepad2 },
  { id: 'games', label: '遊戲介紹', icon: Gamepad2 },
  { id: 'activities', label: '活動公告', icon: CalendarDays },
  { id: 'guide', label: '遊戲攻略', icon: BookOpen },
  { id: 'vip', label: 'VIP 等級', icon: Crown },
  { id: 'help', label: '操作說明', icon: CircleHelp },
]
// 操作說明／VIP 說明頁共用的頁籤，順序與設計稿相同。
const helperNavigation = [
  { id: 'interface', label: '介面說明', target: 'help' },
  { id: 'vip', label: 'VIP說明', target: 'vip' },
  { id: 'topup', label: '點數儲值', target: 'wallet' },
  { id: 'shortcut', label: '建立捷徑', target: 'help' },
]
const partnerIcons = [Crown, Gem, Zap, Target]
const footerLinks = [
  { id: 'games', label: '遊戲介紹' },
  { id: 'activities', label: '活動公告' },
  { id: 'guide', label: '遊戲攻略' },
  { id: 'vip', label: 'VIP 等級' },
  { id: 'help', label: '操作說明' },
  { id: 'design', label: '設計稿' },
]
const packs = [1000, 3000, 5000]

// LINE OAuth 回呼以 /?line=... 導回，這裡統一轉成使用者看得懂的提示。
const lineLoginMessages = {
  unavailable: 'LINE 登入尚未啟用，請改用電子郵件登入。',
  state: '登入驗證逾時，請重新點選 LINE 登入。',
  cancelled: '已取消 LINE 登入。',
  token: 'LINE 登入失敗，請再試一次。',
  profile: '無法取得 LINE 個人資料，請再試一次。',
  inactive: '此帳號已停用，請聯繫客服。',
  error: 'LINE 登入失敗，請稍後再試。',
}
// Channel secret 只在伺服器端，前端一律導向後端發起授權。
const lineLoginHref = '/api/auth/line'

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers },
    credentials: 'same-origin',
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(result.error || '操作失敗，請稍後再試。')
  return result
}

async function fetchAssetJson(path) {
  const response = await fetch(path)
  if (!response.ok) throw new Error(`素材資料載入失敗：${path}`)
  return response.json()
}

function formatPoints(value) {
  return Number(value || 0).toLocaleString('zh-TW')
}

// 首頁活動輪播：橫向滑動卡片列＋左右箭頭＋下方圓點，對應設計稿首頁的活動版位。
function PromoCarousel({ designs, onMore }) {
  const trackRef = useRef(null)
  const [index, setIndex] = useState(0)
  const total = designs.length

  const cardStep = useCallback(() => {
    const track = trackRef.current
    const first = track?.firstElementChild
    return first ? first.getBoundingClientRect().width + 16 : 1
  }, [])

  const scrollToIndex = useCallback((next) => {
    trackRef.current?.scrollTo({ left: next * cardStep(), behavior: 'smooth' })
  }, [cardStep])

  useEffect(() => {
    if (total < 2) return undefined
    const timer = window.setInterval(() => {
      scrollToIndex(index + 1 >= total ? 0 : index + 1)
    }, 6500)
    return () => window.clearInterval(timer)
  }, [index, scrollToIndex, total])

  if (!total) return null

  return (
    <section className="promo-carousel" aria-label="活動宣傳版位">
      <div className="site-width promo-carousel-inner">
        <div
          className="promo-track"
          ref={trackRef}
          onScroll={(event) => {
            const track = event.currentTarget
            setIndex(Math.min(total - 1, Math.max(0, Math.round(track.scrollLeft / cardStep()))))
          }}
        >
          {designs.map((design) => (
            <figure className="promo-slide" key={design.id}>
              <img src={design.image} alt={`活動宣傳設計稿：${design.title}`} />
            </figure>
          ))}
        </div>
        <button
          className="carousel-arrow arrow-prev"
          type="button"
          onClick={() => scrollToIndex(Math.max(0, index - 1))}
          disabled={index === 0}
          aria-label="上一張活動"
        >
          <ChevronLeft size={22} />
        </button>
        <button
          className="carousel-arrow arrow-next"
          type="button"
          onClick={() => scrollToIndex(Math.min(total - 1, index + 1))}
          disabled={index === total - 1}
          aria-label="下一張活動"
        >
          <ChevronRight size={22} />
        </button>
      </div>
      <div className="carousel-dots" role="tablist" aria-label="活動頁次">
        {designs.map((design, position) => (
          <button
            type="button"
            role="tab"
            key={design.id}
            className={position === index ? 'is-active' : ''}
            aria-selected={position === index}
            aria-label={`第 ${position + 1} 張活動`}
            onClick={() => scrollToIndex(position)}
          />
        ))}
      </div>
      <div className="carousel-more">
        <button className="button button-outline-gold" type="button" onClick={onMore}>查看全部活動 <ArrowRight size={15} /></button>
      </div>
    </section>
  )
}

// 操作說明／VIP 說明頁的頁籤列，點「點數儲值」直接開啟會員點數中心。
function HelperTabs({ active, onNavigate, onOpenFeature, onSelect }) {
  return (
    <nav className="helper-tabs" aria-label="操作說明分類">
      {helperNavigation.map((tab) => {
        const isActive = tab.id === active
        return (
          <button
            type="button"
            key={tab.id}
            className={isActive ? 'active' : ''}
            aria-current={isActive ? 'page' : undefined}
            onClick={() => {
              if (tab.target === 'wallet') {
                onOpenFeature('wallet')
                return
              }
              onSelect(tab.id)
              onNavigate(tab.target)
            }}
          >
            {tab.label}
          </button>
        )
      })}
    </nav>
  )
}

const pageIds = platformNavigation
  .map((item) => item.id)
  .concat('design', ...legalPages.map((page) => page.slug))

function requestedPage() {
  // LINE Login Channel 的 Privacy policy URL／Terms of use URL 直接指向 /privacy、/terms，
  // 重新整理或分享時都要能回到同一頁，因此網址優先於 ?page= 參數。
  const legalSlug = legalPageSlugFromUrl()
  if (legalSlug) return legalSlug
  const requested = new URLSearchParams(window.location.search).get('page')
  return requested && pageIds.includes(requested) ? requested : 'lobby'
}

function App() {
  const [user, setUser] = useState(null)
  const [banners, setBanners] = useState([])
  const [activePage, setActivePage] = useState(requestedPage)
  const [gameLibrary, setGameLibrary] = useState([])
  const [designReferences, setDesignReferences] = useState([])
  const [promotionDesigns, setPromotionDesigns] = useState([])
  const [view, setView] = useState('lobby')
  const [modal, setModal] = useState(null)
  const [helpTab, setHelpTab] = useState('interface')
  const [toast, setToast] = useState('')
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  // 後台有設定簡訊商時才顯示「手機登入」頁籤，避免出現收不到簡訊的按鈕。
  const [smsEnabled, setSmsEnabled] = useState(false)

  const notify = useCallback((message) => {
    setToast(message)
    window.setTimeout(() => setToast(''), 3200)
  }, [])

  // 法務頁是可被外部連結的實體網址，需支援上一頁／下一頁與瀏覽器分頁標題。
  useEffect(() => {
    const handlePopState = () => setActivePage(requestedPage())
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  useEffect(() => {
    const legalPage = legalPageMap[activePage]
    document.title = legalPage ? `${legalPage.title}｜金探吉` : '金探吉遊戲平台'
  }, [activePage])

  // LINE 登入完成後導回 /?line=ok，提示結果並清掉參數，避免重新整理重複提示。
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const result = params.get('line')
    if (!result) return
    params.delete('line')
    const query = params.toString()
    window.history.replaceState({}, '', `${window.location.pathname}${query ? `?${query}` : ''}`)
    if (result !== 'ok') {
      notify(lineLoginMessages[result] || 'LINE 登入失敗，請再試一次。')
      return
    }
    api('/api/me')
      .then(({ user: account }) => {
        if (!account) return
        setUser(account)
        notify(`歡迎${account.displayName}，LINE 登入成功！`)
      })
      .catch(() => {})
  }, [notify])

  useEffect(() => {
    let active = true
    Promise.all([api('/api/me'), api('/api/banners')])
      .then(([account, bannerResponse]) => {
        if (!active) return
        setUser(account.user)
        setBanners(bannerResponse.banners)
      })
      .catch((error) => {
        if (active) notify(error.message)
      })
    api('/api/auth/methods')
      .then(({ methods }) => { if (active) setSmsEnabled(Boolean(methods?.sms)) })
      .catch(() => {})
    Promise.all([
      fetchAssetJson('/assets/game-library.json'),
      fetchAssetJson('/assets/design-references.json'),
      fetchAssetJson('/assets/promotion-designs.json'),
    ])
      .then(([gameAssets, designAssets, promotionAssets]) => {
        if (!active) return
        setGameLibrary(gameAssets)
        setDesignReferences(designAssets)
        setPromotionDesigns(promotionAssets)
      })
      .catch((error) => {
        if (active) notify(error.message)
      })
    return () => { active = false }
  }, [notify])

  const copyToClipboard = useCallback(async (text, message) => {
    try {
      await navigator.clipboard.writeText(text)
      notify(message)
    } catch {
      notify('複製失敗，請手動複製。')
    }
  }, [notify])

  function navigateToPage(nextPage) {
    const nextLegal = legalPageMap[nextPage]
    const leavingLegal = Boolean(legalPageMap[requestedPage()])
    setActivePage(nextPage)
    setMobileMenuOpen(false)
    if (nextLegal) {
      window.history.pushState({ page: nextPage }, '', nextLegal.path)
    } else if (leavingLegal) {
      // 從法務頁返回時把網址還原，避免重新整理後仍停在條款頁。
      window.history.pushState({ page: nextPage }, '', nextPage === 'lobby' ? '/' : `/?page=${nextPage}`)
    }
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const legalDocument = modal?.type === 'legal'
    ? legalDocuments.find((document) => document.name === modal.doc)
    : null

  async function handleLogout() {
    try {
      await api('/api/auth/logout', { method: 'POST' })
      setUser(null)
      setView('lobby')
      setActivePage('lobby')
      notify('已安全登出')
    } catch (error) {
      notify(error.message)
    }
  }

  function openMemberFeature(feature) {
    if (!user) {
      setModal({ type: 'auth', intent: feature })
      return
    }
    setModal({ type: feature })
  }

  if (view === 'admin' && user?.role === 'admin') {
    return (
      <AdminConsole
        user={user}
        onBack={() => setView('lobby')}
        onLogout={handleLogout}
        notify={notify}
      />
    )
  }

  return (
    <div className="site-shell">
      <header className="site-header">
        <div className="site-width header-inner">
          <button className="brand-button" type="button" onClick={() => { setView('lobby'); navigateToPage('lobby') }} aria-label="返回首頁">
            <img src="/assets/kingtanji-brand.png" alt="金探吉" />
          </button>
          <button
            className="mobile-menu-button"
            type="button"
            aria-label="切換選單"
            onClick={() => setMobileMenuOpen((open) => !open)}
          >
            {mobileMenuOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
          <nav className={`main-nav ${mobileMenuOpen ? 'is-open' : ''}`} aria-label="主要選單">
            {platformNavigation.map(({ id, label }) => (
              <button
                type="button"
                key={id}
                className={activePage === id ? 'active' : ''}
                aria-current={activePage === id ? 'page' : undefined}
                onClick={() => navigateToPage(id)}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              className={activePage === 'design' ? 'active' : ''}
              onClick={() => navigateToPage('design')}
            >
              設計稿
            </button>
          </nav>
          <div className="header-actions">
            {user ? (
              <>
                <button className="points-pill" type="button" onClick={() => goTo(`${playerBase}/?view=wallet`)}>
                  <Coins size={16} /> {formatPoints(user.points)} <ChevronDown size={14} />
                </button>
                <button className="icon-button account-button" type="button" onClick={() => goTo(`${playerBase}/?view=profile`)} aria-label="會員資料">
                  <Users size={18} />
                </button>
                {user.role === 'admin' && (
                  <button className="admin-shortcut" type="button" onClick={() => goTo(adminBase)}>管理後台</button>
                )}
                <button className="icon-button" type="button" onClick={handleLogout} aria-label="登出"><LogOut size={18} /></button>
              </>
            ) : (
              <>
                <button className="header-cta header-cta-line" type="button" onClick={() => goTo(lineLoginHref)}>
                  <MessageCircle size={15} /> LINE 登入
                </button>
                <button className="header-cta header-cta-play" type="button" onClick={() => goTo(playerBase)}>網頁立即玩</button>
              </>
            )}
          </div>
        </div>
      </header>

      <main className={activePage === 'lobby' ? 'lobby-main' : 'platform-main'}>
        {activePage === 'lobby' ? (
          <>
        <section className="hero-banner">
          <div className="hero-banner-grid" aria-hidden="true" />
          <div className="site-width hero-banner-inner">
            <div className="hero-banner-copy">
              <img className="hero-wordmark" src="/assets/kingtanji-brand.png" alt="金探吉" />
              <p className="hero-tagline">{brand.tagline}</p>
              <div className="hero-cta-row">
                <a className="hero-pill" href={brand.lineUrl} target="_blank" rel="noreferrer">
                  <img src="/assets/design/component-12.png" alt="點LINE立即玩" />
                </a>
                <button className="hero-pill" type="button" onClick={() => goTo(playerBase)}>
                  <img src="/assets/design/component-13.png" alt="網頁版立即玩" />
                </button>
              </div>
            </div>
            <div className="hero-banner-art">
              <img src="/assets/kingtanji-logo.png" alt="金探吉遊戲角色" />
            </div>
          </div>
        </section>

        <PromoCarousel designs={promotionDesigns} onMore={() => navigateToPage('activities')} />

        <section className="announcement-strip">
          <div className="site-width announcement-inner">
            <span className="announcement-icon"><Bell size={16} /></span>
            <strong>活動公告</strong>
            <p>{banners[0]?.title || '歡迎來到金探吉！遊戲內容與活動將陸續上線，敬請期待。'}</p>
            <button type="button" onClick={() => navigateToPage('activities')}>查看公告 <ArrowRight size={14} /></button>
          </div>
        </section>

        <section className="content-section site-width" id="game-categories">
          <div className="section-title-art">
            <img src="/assets/design/title-featured-games.png" alt="精選遊戲" />
          </div>
          <div className="category-card-grid">
            {featuredCategories.map((category) => (
              <button className="category-card" key={category.name} type="button" onClick={() => navigateToPage('games')}>
                <span className="category-card-art"><img src={category.image} alt="" /></span>
                <span className="category-card-name">{category.name}</span>
              </button>
            ))}
          </div>
          <div className="section-actions">
            <button className="button button-outline-gold" type="button" onClick={() => navigateToPage('games')}>
              瀏覽全部遊戲 <ArrowRight size={16} />
            </button>
          </div>
        </section>

        <section className="content-section site-width partners-section">
          <h2 className="partners-title"><Sparkles size={17} /> 合作夥伴 <Sparkles size={17} /></h2>
          <div className="partner-row">
            {partners.map((partner, index) => {
              const PartnerIcon = partnerIcons[index] || Crown
              return (
                <div className="partner-item" key={partner.name}>
                  <span className="partner-mark"><PartnerIcon size={22} /></span>
                  <span className="partner-copy">
                    <strong>{partner.name}</strong>
                    {partner.en && <small>{partner.en}</small>}
                  </span>
                </div>
              )
            })}
          </div>
          <p className="partners-note">合作夥伴名單依設計稿排列，官方 LOGO 檔案尚未提供，目前以字標呈現。</p>
        </section>

          </>
        ) : legalPageMap[activePage] ? (
          <LegalPage document={legalPageMap[activePage]} onNavigate={navigateToPage} />
        ) : (
          <PlatformPage
            page={activePage}
            gameLibrary={gameLibrary}
            designReferences={designReferences}
            promotionDesigns={promotionDesigns}
            onOpenFeature={openMemberFeature}
            onNavigate={navigateToPage}
            helpTab={helpTab}
            setHelpTab={setHelpTab}
          />
        )}
      </main>

      <footer className="site-footer">
        <div className="site-width footer-top">
          <img className="footer-logo" src="/assets/kingtanji-brand.png" alt="金探吉" />
          <div className="footer-disclaimer">
            {siteDisclaimer.map((line) => <p key={line}>{line}</p>)}
          </div>
          <div className="footer-cta">
            <button className="footer-pill footer-pill-blue" type="button" onClick={() => goTo(`${playerBase}/?view=wallet`)}>點數儲值</button>
            <button className="footer-pill footer-pill-gold" type="button" onClick={() => goTo(playerBase)}>網頁版立即玩</button>
          </div>
        </div>
        <div className="site-width footer-service">
          {serviceInfo.map((item) => (
            <div className="service-item" key={item.id}>
              <span className="service-icon">
                {item.id === 'line' && <img src="/assets/design/component-32.png" alt="" />}
                {item.id === 'facebook' && <img src="/assets/design/component-33.png" alt="" />}
                {item.id === 'service' && <Headphones size={17} />}
                {item.id === 'maintenance' && <Wrench size={17} />}
              </span>
              <span className="service-copy"><small>{item.label}</small><strong>{item.value}</strong></span>
              {item.id === 'line' && (
                <button className="service-copy-button" type="button" aria-label="複製 LINE ID" onClick={() => copyToClipboard(item.value, '官方 LINE ID 已複製')}>
                  <Copy size={14} />
                </button>
              )}
            </div>
          ))}
        </div>
        <div className="site-width footer-shortcuts">
          {footerLinks.map((link) => (
            <button type="button" key={link.id} onClick={() => navigateToPage(link.id)}>{link.label}</button>
          ))}
          <button type="button" onClick={() => openMemberFeature('referrals')}>推薦好友</button>
          <button type="button" onClick={() => openMemberFeature('wallet')}>點數紀錄</button>
        </div>
        <div className="footer-bottom">
          <div className="site-width">
            <span>版權所有 © 2025 金探吉 版權所有</span>
            <nav aria-label="法規與條款">
              {legalDocuments.map((document) => {
                // 隱私權政策／服務條款改為獨立頁面（/privacy、/terms），其餘條文仍以彈窗呈現。
                const slug = legalPageSlugByName[document.name]
                return (
                  <button
                    type="button"
                    key={document.name}
                    onClick={() => (slug ? navigateToPage(slug) : setModal({ type: 'legal', doc: document.name }))}
                  >
                    {document.name}
                  </button>
                )
              })}
            </nav>
          </div>
        </div>
      </footer>

      <nav className="mobile-tabbar" aria-label="行動版主選單">
        {platformNavigation.slice(0, 5).map(({ id, label, icon: Icon }) => (
          <button type="button" key={id} className={activePage === id ? 'active' : ''} onClick={() => navigateToPage(id)}>
            <Icon size={19} /><span>{id === 'lobby' ? '大廳' : label}</span>
          </button>
        ))}
      </nav>
      {modal?.type === 'auth' && (
        <AuthDialog
          initialMode={modal.mode || 'login'}
          smsEnabled={smsEnabled}
          referralCode={new URLSearchParams(window.location.search).get('ref') || ''}
          onClose={() => setModal(null)}
          onAuthenticated={(nextUser) => {
            setUser(nextUser)
            setModal(null)
            if (modal.intent) setModal({ type: modal.intent })
            notify(`歡迎${nextUser.displayName}，祝你玩得愉快！`)
          }}
          notify={notify}
        />
      )}
      {modal?.type === 'wallet' && user && (
        <WalletDialog
          user={user}
          onClose={() => setModal(null)}
          onBalanceChange={(points) => setUser((current) => ({ ...current, points }))}
          notify={notify}
        />
      )}
      {modal?.type === 'referrals' && user && <ReferralDialog user={user} onClose={() => setModal(null)} notify={notify} />}
      {modal?.type === 'account' && user && (
        <Dialog title="會員資料" onClose={() => setModal(null)}>
          <div className="account-summary">
            <div className="account-avatar">{user.displayName.slice(0, 1)}</div>
            <div><strong>{user.displayName}</strong><span>{user.email}</span></div>
          </div>
          <div className="account-points"><span>目前遊戲點數</span><strong><Coins size={19} /> {formatPoints(user.points)}</strong></div>
          {user.role === 'admin' && <button className="button button-navy full-width" type="button" onClick={() => { setModal(null); setView('admin') }}><LayoutDashboard size={16} /> 開啟管理後台</button>}
          <button className="button button-outline full-width" type="button" onClick={handleLogout}><LogOut size={16} /> 登出帳號</button>
        </Dialog>
      )}
      {modal?.type === 'legal' && legalDocument && (
        <Dialog title={legalDocument.name} onClose={() => setModal(null)}>
          <div className="legal-document">
            <p className="legal-body">{legalDocument.body}</p>
            <ul className="legal-disclaimer">
              {siteDisclaimer.map((line) => <li key={line}>{line}</li>)}
            </ul>
            <p className="legal-note"><ShieldCheck size={14} /> {legalNotice}</p>
          </div>
        </Dialog>
      )}
      {toast && <div className="toast-message" role="status">{toast}</div>}
    </div>
  )
}

// 隱私權政策／服務條款共用版型；內容來自 packages/shared/legal.js，與前台遊戲平台一致。
function LegalPage({ document, onNavigate }) {
  const otherPage = legalPages.find((page) => page.slug !== document.slug)

  return (
    <article className="legal-page site-width">
      <header className="legal-page-head">
        <p className="legal-page-eyebrow">LEGAL · {document.englishTitle}</p>
        <h1>{document.title}</h1>
        <p className="legal-page-meta">最後更新：{document.updatedAt}｜適用網站：ktj.ktj888.com、play.ktj888.com</p>
        <p className="legal-page-lead">{document.summary}</p>
      </header>

      <nav className="legal-page-tabs" aria-label="法務文件">
        {legalPages.map((page) => (
          <button
            type="button"
            key={page.slug}
            className={page.slug === document.slug ? 'active' : ''}
            aria-current={page.slug === document.slug ? 'page' : undefined}
            onClick={() => onNavigate(page.slug)}
          >
            {page.title}
          </button>
        ))}
      </nav>

      <div className="legal-page-body">
        {document.sections.map((section) => (
          <section className="legal-page-section" key={section.heading}>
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

      <footer className="legal-page-foot">
        <p>如對本{document.title}有任何疑問，歡迎透過官方 LINE {brand.lineId} 與客服聯繫（服務時間 09:00–00:00）。</p>
        <div className="legal-page-actions">
          <button className="button button-quiet" type="button" onClick={() => onNavigate(otherPage.slug)}>
            前往{otherPage.title} <ArrowRight size={16} />
          </button>
          <button className="button button-outline" type="button" onClick={() => onNavigate('lobby')}>
            回首頁
          </button>
        </div>
      </footer>
    </article>
  )
}

function PlatformPage({ page, gameLibrary, designReferences, promotionDesigns, onOpenFeature, onNavigate, helpTab, setHelpTab }) {
  const [searchText, setSearchText] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('全部')
  const [currentPage, setCurrentPage] = useState(1)
  const [selectedDesignGroup, setSelectedDesignGroup] = useState('全部')
  const perPage = 56
  const pageInfo = {
    games: { label: '精選遊戲', eyebrow: 'GAME COLLECTION', description: '從已整理的遊戲分類圖示中瀏覽設計素材。' },
    activities: { label: '活動公告', eyebrow: 'BRAND CAMPAIGNS', description: '活動頁面及品牌廣告視覺設計稿。' },
    guide: { label: '遊戲攻略', eyebrow: 'GAME GUIDE', description: '依照現有攻略、遊戲介紹版面整理的瀏覽入口。' },
    vip: { label: 'VIP 等級', eyebrow: 'MEMBER PRIVILEGES', description: 'VIP 等級、門檻、福利與時效說明。' },
    help: { label: '操作說明', eyebrow: 'HOW TO PLAY', description: '參考既有教學稿，了解平台與會員功能。' },
    design: { label: '金探吉設計素材', eyebrow: 'DESIGN ARCHIVE', description: '在網站內預覽原有網頁設計、手機畫面、介面元件與品牌分類圖。' },
  }[page]
  const filteredGames = useMemo(() => gameLibrary.filter((game) => (
    (selectedCategory === '全部' || game.category === selectedCategory)
    && `${game.name} ${game.sourceName}`.toLocaleLowerCase().includes(searchText.trim().toLocaleLowerCase())
  )), [gameLibrary, searchText, selectedCategory])
  const totalPages = Math.max(1, Math.ceil(filteredGames.length / perPage))
  const pageGames = filteredGames.slice((currentPage - 1) * perPage, currentPage * perPage)
  const designGroups = ['全部', ...new Set(designReferences.map((item) => item.group))]
  const filteredDesigns = selectedDesignGroup === '全部'
    ? designReferences
    : designReferences.filter((item) => item.group === selectedDesignGroup)
  const findDesign = (title) => designReferences.find((item) => item.title === title)
  const guides = [
    { title: '遊戲攻略', image: findDesign('遊戲攻略') },
    { title: '遊戲介紹', image: findDesign('遊戲攻略內文') },
    { title: '精選遊戲', image: findDesign('精選遊戲頁') },
  ].filter((item) => item.image)
  const helpPages = [
    { title: '會員介面說明', image: findDesign('介面說明') },
    { title: '建立桌面捷徑', image: findDesign('建立捷徑') },
    { title: '點數操作教學稿', image: findDesign('儲值教學') },
  ].filter((item) => item.image)
  const activityPages = [
    { title: '活動列表頁設計', image: findDesign('活動資訊') },
    { title: '活動詳細頁設計', image: findDesign('活動資訊內文') },
  ].filter((item) => item.image)
  const vipPage = findDesign('VIP 說明')

  function updateSearch(value) {
    setSearchText(value)
    setCurrentPage(1)
  }

  function updateCategory(value) {
    setSelectedCategory(value)
    setCurrentPage(1)
  }

  return (
    <section className={`platform-page platform-page-${page}`}>
      <div className="site-width">
        {page === 'games' ? (
          <header className="games-hero">
            <div className="games-hero-copy">
              <h1>{gamesPageCopy.heading}</h1>
              <h2>{gamesPageCopy.subheading}</h2>
              {gamesPageCopy.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
              {gamesPageCopy.notices.map((notice) => <p className="games-hero-notice" key={notice}>{notice}</p>)}
            </div>
            <img className="games-hero-art" src="/assets/kingtanji-logo.png" alt="金探吉遊戲角色" />
          </header>
        ) : (
          <header className="platform-page-heading">
            <div>
              <span className="eyebrow eyebrow-dark">{pageInfo.eyebrow}</span>
              <h1>{pageInfo.label}</h1>
              <p>{pageInfo.description}</p>
            </div>
            <img src="/assets/web-small-logo.png" alt="金探吉" />
          </header>
        )}

        {page === 'games' && (
          <section className="game-wall-section">
            <div className="wall-tabs" role="tablist" aria-label="遊戲分類">
              {wallCategories.map((name) => (
                <button
                  type="button"
                  role="tab"
                  key={name}
                  aria-selected={selectedCategory === name}
                  className={selectedCategory === name ? 'active' : ''}
                  onClick={() => updateCategory(name)}
                >
                  {name}
                </button>
              ))}
              <label className="game-search wall-search">
                <Search size={16} />
                <input type="search" value={searchText} onChange={(event) => updateSearch(event.target.value)} placeholder="搜尋遊戲名稱" aria-label="搜尋遊戲名稱" />
              </label>
            </div>
            <p className="wall-count">共 {filteredGames.length.toLocaleString('zh-TW')} 款遊戲，以下為既有遊戲 ICON 素材，尚未串接遊戲供應商。</p>
            {pageGames.length ? (
              <div className="game-wall">
                {pageGames.map((game) => (
                  <figure className="wall-tile" key={game.id}>
                    <img src={game.image} alt={`${game.name}（${game.category}）`} title={game.name} loading="lazy" />
                  </figure>
                ))}
              </div>
            ) : (
              <div className="empty-games">
                <div className="empty-game-icon"><Search size={25} /></div>
                <h3>找不到符合的素材</h3>
                <p>請嘗試其他名稱，或切換至其他遊戲分類。</p>
              </div>
            )}
            {filteredGames.length > perPage && (
              <nav className="catalog-pagination" aria-label="遊戲素材頁次">
                <button type="button" disabled={currentPage === 1} onClick={() => setCurrentPage((current) => current - 1)}>上一頁</button>
                <span>第 {currentPage} / {totalPages} 頁</span>
                <button type="button" disabled={currentPage === totalPages} onClick={() => setCurrentPage((current) => current + 1)}>下一頁</button>
              </nav>
            )}
          </section>
        )}

        {page === 'activities' && (
          <>
            <section className="campaign-heading">
              <h2><Trophy size={22} /> 好康不間斷</h2>
              <p>{activitiesIntro}</p>
            </section>
            <div className="promotion-grid">
              {promotionDesigns.map((design, index) => (
                <article className="promotion-card" key={design.id}>
                  <img src={design.image} alt={`品牌宣傳設計稿 ${index + 1}`} title={design.title} loading="lazy" />
                  <span className="promotion-card-bar">品牌宣傳設計稿 {String(index + 1).padStart(2, '0')}</span>
                </article>
              ))}
            </div>
            <p className="visual-caution"><CircleHelp size={16} /> 圖中活動文案與優惠內容為既有設計稿，非現行活動；實際優惠內容以平台正式公告為準。</p>
            <PageDesignGrid title="活動頁面設計稿" items={activityPages} />
          </>
        )}

        {page === 'guide' && (
          <>
            <PageDesignGrid title="攻略與遊戲介紹設計" items={guides} />
            <section className="info-panel guide-note">
              <BookOpen size={23} />
              <div><strong>內容持續建置中</strong><p>現有素材包含攻略與遊戲介紹頁面設計稿；實際遊戲玩法與攻略內容，待供應商遊戲確認後再補上。</p></div>
            </section>
          </>
        )}

        {page === 'vip' && (
          <>
            <HelperTabs active="vip" onNavigate={onNavigate} onOpenFeature={onOpenFeature} onSelect={setHelpTab} />
            <section className="vip-panel">
              <h2 className="vip-intro-title">{vipCopy.introduction}</h2>
              <ol className="vip-rules">
                {vipCopy.rules.map((rule) => <li key={rule}>{rule}</li>)}
              </ol>
              <h3 className="vip-table-title">{vipCopy.tableCaption}</h3>
              <div className="vip-table-wrap">
                <table className="vip-table">
                  <thead>
                    <tr>
                      <th scope="col">會員等級</th>
                      {vipCopy.tiers.map((tier) => (
                        <th scope="col" key={tier.level}>
                          <img src={tier.badge} alt={`${tier.label} ${tier.level}`} loading="lazy" />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {vipRows.map((row) => (
                      <tr key={row.label}>
                        <th scope="row">{row.label}</th>
                        {row.values.map((value, position) => (
                          <td key={`${row.label}-${position}`} className={value === '×' ? 'is-blocked' : ''}>{value}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="vip-note">{vipNotice}</p>
              <a className="button button-outline-gold" href={`${playerBase}/?view=profile`}>查看會員資料 <ArrowRight size={15} /></a>
            </section>
            {vipPage && (
              <PageDesignGrid title="操作說明與 VIP 設計稿" items={[{ title: 'VIP 會員說明', image: vipPage }]} />
            )}
          </>
        )}

        {page === 'help' && (
          <>
            <HelperTabs active={helpTab} onNavigate={onNavigate} onOpenFeature={onOpenFeature} onSelect={setHelpTab} />
            <PageDesignGrid
              title={helpTab === 'shortcut' ? '建立桌面捷徑' : '依照原始教學稿整理'}
              items={helpTab === 'shortcut'
                ? helpPages.filter((item) => item.title === '建立桌面捷徑')
                : helpPages.filter((item) => item.title !== '建立桌面捷徑')}
            />
            <section className="info-panel help-wallet">
              <span className="help-wallet-icon"><Coins size={22} /></span>
              <div><strong>目前僅有開發測試點數</strong><p>網站沒有串接真實金流。登入後可在「點數中心」查看帳本及使用測試儲值；測試點數不代表付款或現金價值。</p></div>
              <button className="button button-outline" type="button" onClick={() => onOpenFeature('wallet')}>開啟點數中心</button>
            </section>
          </>
        )}

        {page === 'design' && (
          <section className="asset-gallery-section design-archive">
            <div className="catalog-controls">
              <div><strong>原始視覺素材預覽</strong><span>網頁稿、行動版介面、UI 元件與分類圖示</span></div>
              <span className="design-count">{designReferences.length} 項</span>
            </div>
            <div className="design-filter-list" aria-label="設計稿分類">
              {designGroups.map((group) => (
                <button type="button" key={group} className={selectedDesignGroup === group ? 'active' : ''} onClick={() => setSelectedDesignGroup(group)}>{group}</button>
              ))}
            </div>
            <div className="design-reference-grid">
              {filteredDesigns.map((design) => (
                <figure className="design-reference-card" key={design.image}>
                  <img src={design.image} alt={`${design.title}設計預覽`} loading="lazy" />
                  <figcaption><strong>{design.title}</strong><span>{design.group}</span></figcaption>
                </figure>
              ))}
            </div>
          </section>
        )}
      </div>
    </section>
  )
}

function PageDesignGrid({ title, items }) {
  return (
    <section className="asset-gallery-section">
      <div className="asset-section-heading">
        <div><span className="eyebrow eyebrow-dark">ORIGINAL PAGE DESIGN</span><h2>{title}</h2></div>
        <span>沿用既有網站版面設計</span>
      </div>
      <div className="page-design-grid">
        {items.map((item) => (
          <figure className="page-design-card" key={item.image.image}>
            <img src={item.image.image} alt={`${item.title}原始設計稿`} loading="lazy" />
            <figcaption>{item.title}</figcaption>
          </figure>
        ))}
      </div>
    </section>
  )
}

function Dialog({ title, onClose, children, size = '' }) {
  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className={`dialog-card ${size}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="dialog-heading"><div><span className="eyebrow eyebrow-dark">金探吉會員中心</span><h2>{title}</h2></div><button className="icon-button" type="button" onClick={onClose} aria-label="關閉"><X size={20} /></button></div>
        {children}
      </section>
    </div>
  )
}

function AuthDialog({ initialMode, referralCode, onClose, onAuthenticated, notify, smsEnabled = false }) {
  const [mode, setMode] = useState(initialMode)
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState({ displayName: '', email: '', password: '', referralCode })
  const isRegister = mode === 'register'
  const isSms = mode === 'sms'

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
    <Dialog title={isSms ? '手機驗證碼登入' : isRegister ? '建立會員帳號' : '會員登入'} onClose={onClose}>
      <div className={`auth-switch${smsEnabled ? ' auth-switch-three' : ''}`}>
        <button className={mode === 'login' ? 'active' : ''} type="button" onClick={() => setMode('login')}>會員登入</button>
        <button className={mode === 'register' ? 'active' : ''} type="button" onClick={() => setMode('register')}>免費註冊</button>
        {smsEnabled && (
          <button className={isSms ? 'active' : ''} type="button" onClick={() => setMode('sms')}>手機登入</button>
        )}
      </div>
      {isSms ? (
        <SmsLoginForm
          onAuthenticated={onAuthenticated}
          notify={notify}
          onCancel={() => setMode('login')}
        />
      ) : (
        <>
          <a className="auth-line-button" href={lineLoginHref}>
            <MessageCircle size={17} /> 使用 LINE 登入
          </a>
          <p className="auth-divider"><span>或使用電子郵件</span></p>
          <form className="form-stack" onSubmit={submit}>
        {isRegister && <label>會員暱稱<input required minLength="2" maxLength="40" autoComplete="nickname" value={form.displayName} onChange={(event) => setForm({ ...form, displayName: event.target.value })} placeholder="輸入暱稱" /></label>}
        <label>電子郵件<input required type="email" autoComplete="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} placeholder="name@example.com" /></label>
        <label>密碼<input required type="password" minLength="10" autoComplete={isRegister ? 'new-password' : 'current-password'} value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} placeholder={isRegister ? '至少 10 個字元' : '輸入密碼'} /></label>
        {isRegister && <label>推薦碼 <span className="label-optional">選填</span><input maxLength="12" value={form.referralCode} onChange={(event) => setForm({ ...form, referralCode: event.target.value.toUpperCase() })} placeholder="好友推薦碼" /></label>}
        <p className="form-note"><ShieldCheck size={14} /> 遊戲點數僅供平台內遊玩，不可兌現或轉讓。</p>
        <button className="button button-gold full-width submit-button" type="submit" disabled={busy}>
          {busy ? '請稍候…' : isRegister ? '建立會員帳號' : '登入金探吉'} <ArrowRight size={16} />
        </button>
          </form>
        </>
      )}
    </Dialog>
  )
}

function WalletDialog({ user, onClose, onBalanceChange, notify }) {
  const [tab, setTab] = useState('topup')
  const [entries, setEntries] = useState([])
  const [busy, setBusy] = useState(false)
  const [isDevelopment, setIsDevelopment] = useState(false)

  useEffect(() => {
    api('/api/wallet').then(({ entries: data }) => setEntries(data)).catch((error) => notify(error.message))
    api('/api/health').then(() => setIsDevelopment(import.meta.env.DEV)).catch(() => {})
  }, [notify])

  async function testTopup(amount) {
    setBusy(true)
    try {
      const response = await api('/api/wallet/test-topup', { method: 'POST', body: JSON.stringify({ amount }) })
      onBalanceChange(response.balance)
      const { entries: data } = await api('/api/wallet')
      setEntries(data)
      setTab('ledger')
      notify(`測試點數已加入：${formatPoints(amount)} 點`)
    } catch (error) {
      notify(error.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog title="點數中心" onClose={onClose}>
      <div className="wallet-balance">
        <span>目前遊戲點數</span>
        <strong><Coins size={24} /> {formatPoints(user.points)}</strong>
        <small>僅供平台遊玩使用，不可兌現、轉讓或交易</small>
      </div>
      <div className="auth-switch wallet-switch">
        <button className={tab === 'topup' ? 'active' : ''} type="button" onClick={() => setTab('topup')}>點數儲值</button>
        <button className={tab === 'ledger' ? 'active' : ''} type="button" onClick={() => setTab('ledger')}>點數紀錄</button>
      </div>
      {tab === 'topup' ? (
        <div className="wallet-packs">
          <div className="test-mode-notice"><CircleHelp size={16} /><span>目前為開發測試版本，以下操作不會收款，僅會加入測試點數。</span></div>
          {packs.map((amount, index) => (
            <button type="button" className="wallet-pack" key={amount} onClick={() => testTopup(amount)} disabled={busy || !isDevelopment}>
              <span className="pack-symbol"><Coins size={19} /></span>
              <span><strong>{formatPoints(amount)} 點</strong><small>{index === 1 ? '人氣方案' : '測試儲值'}</small></span>
              <ArrowRight size={17} />
            </button>
          ))}
          {!isDevelopment && <p className="form-note">正式環境不提供測試儲值，真實金流尚未串接。</p>}
        </div>
      ) : (
        <div className="ledger-list">
          {entries.length ? entries.map((entry) => (
            <div className="ledger-entry" key={entry.id}>
              <span className={`ledger-icon ${entry.amount < 0 ? 'negative' : ''}`}>{entry.amount < 0 ? <ArrowDownRight size={16} /> : <ArrowUpRight size={16} />}</span>
              <span className="ledger-description"><strong>{entry.description}</strong><small>{new Date(`${entry.createdAt.replace(' ', 'T')}Z`).toLocaleString('zh-TW')}</small></span>
              <strong className={entry.amount < 0 ? 'amount-negative' : 'amount-positive'}>{entry.amount > 0 ? '+' : ''}{formatPoints(entry.amount)}</strong>
            </div>
          )) : <div className="empty-state-small">目前還沒有點數異動紀錄</div>}
        </div>
      )}
    </Dialog>
  )
}

function ReferralDialog({ user, onClose, notify }) {
  const [referrals, setReferrals] = useState([])
  const referralUrl = `${window.location.origin}/?ref=${encodeURIComponent(user.referralCode)}`
  useEffect(() => {
    api('/api/referrals').then(({ referrals: rows }) => setReferrals(rows)).catch((error) => notify(error.message))
  }, [notify])

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(referralUrl)
      notify('推薦連結已複製')
    } catch {
      notify('無法複製連結，請手動選取並複製。')
    }
  }

  return (
    <Dialog title="推薦好友" onClose={onClose}>
      <div className="referral-hero"><div className="referral-gift"><Gift size={25} /></div><h3>好朋友一起來尋寶</h3><p>分享專屬連結，推薦獎勵辦法將於平台規則確認後公告。</p></div>
      <div className="referral-code-box"><span>我的推薦碼</span><strong>{user.referralCode}</strong><button className="button button-navy" type="button" onClick={copyLink}><Copy size={15} /> 複製連結</button></div>
      <div className="referral-list-heading"><strong>推薦註冊紀錄</strong><span>{referrals.length} 位</span></div>
      {referrals.length ? (
        <div className="referral-list">{referrals.map((referral, index) => <div className="referral-row" key={`${referral.displayName}-${index}`}><span>{referral.displayName}</span><span className="status-badge"><span /> 獎勵規則待設定</span></div>)}</div>
      ) : <div className="empty-state-small">分享你的連結，好友註冊後會顯示於此。</div>}
    </Dialog>
  )
}

function AdminConsole({ user, onBack, onLogout, notify }) {
  const [section, setSection] = useState('overview')
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [form, setForm] = useState({ name: '', category: '電子', provider: '' })
  const [bannerForm, setBannerForm] = useState({ title: '', subtitle: '' })
  const [adjustments, setAdjustments] = useState({})

  const loadSection = useCallback(() => {
    const endpoints = {
      overview: '/api/admin/overview',
      games: '/api/admin/games',
      members: '/api/admin/members',
      referrals: '/api/admin/referrals',
      banners: '/api/admin/banners',
    }
    return api(endpoints[section])
  }, [section])

  useEffect(() => {
    let active = true
    loadSection()
      .then((result) => {
        if (active) setData(result)
      })
      .catch((error) => {
        if (active) notify(error.message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [loadSection, notify])

  function reloadSection() {
    setLoading(true)
    loadSection()
      .then(setData)
      .catch((error) => notify(error.message))
      .finally(() => setLoading(false))
  }

  function selectSection(nextSection) {
    setLoading(true)
    setSection(nextSection)
  }

  async function addGame(event) {
    event.preventDefault()
    try {
      await api('/api/admin/games', { method: 'POST', body: JSON.stringify(form) })
      setForm({ name: '', category: '電子', provider: '' })
      notify('遊戲已加入目錄，預設為未啟用狀態')
      reloadSection()
    } catch (error) {
      notify(error.message)
    }
  }

  async function toggleGame(game) {
    try {
      await api(`/api/admin/games/${game.id}`, { method: 'PATCH', body: JSON.stringify({ enabled: !game.enabled }) })
      reloadSection()
    } catch (error) {
      notify(error.message)
    }
  }

  async function adjustPoints(member) {
    const adjustment = adjustments[member.id] || {}
    try {
      await api(`/api/admin/members/${member.id}/points`, {
        method: 'POST',
        body: JSON.stringify({ amount: Number(adjustment.amount), description: adjustment.description }),
      })
      notify(`已更新 ${member.displayName} 的點數`)
      setAdjustments({ ...adjustments, [member.id]: { amount: '', description: '' } })
      reloadSection()
    } catch (error) {
      notify(error.message)
    }
  }

  async function addBanner(event) {
    event.preventDefault()
    try {
      await api('/api/admin/banners', { method: 'POST', body: JSON.stringify(bannerForm) })
      setBannerForm({ title: '', subtitle: '' })
      notify('活動已建立')
      reloadSection()
    } catch (error) {
      notify(error.message)
    }
  }

  async function toggleBanner(banner) {
    try {
      await api(`/api/admin/banners/${banner.id}`, { method: 'PATCH', body: JSON.stringify({ enabled: !banner.enabled }) })
      reloadSection()
    } catch (error) {
      notify(error.message)
    }
  }

  const navigation = [
    { id: 'overview', label: '總覽', icon: LayoutDashboard },
    { id: 'games', label: '遊戲目錄', icon: Gamepad2 },
    { id: 'members', label: '會員與點數', icon: Users },
    { id: 'referrals', label: '推薦紀錄', icon: Gift },
    { id: 'banners', label: '活動橫幅', icon: Ticket },
  ]
  const heading = navigation.find((item) => item.id === section)?.label

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <button className="admin-brand" type="button" onClick={onBack}><img src="/assets/kingtanji-logo.png" alt="金探吉" /><span>平台管理中心</span></button>
        <div className="admin-nav-label">管理選單</div>
        <nav>{navigation.map(({ id, label, icon: Icon }) => <button type="button" className={section === id ? 'active' : ''} key={id} onClick={() => selectSection(id)}><Icon size={18} />{label}</button>)}</nav>
        <div className="admin-sidebar-bottom"><span className="admin-avatar">{user.displayName.slice(0, 1)}</span><span><strong>{user.displayName}</strong><small>系統管理員</small></span><button type="button" onClick={onLogout} aria-label="登出"><LogOut size={17} /></button></div>
      </aside>
      <main className="admin-main">
        <header className="admin-topbar"><div><button className="back-to-lobby" type="button" onClick={onBack}>← 返回遊戲大廳</button><h1>{heading}</h1></div><div className="admin-topbar-right"><span className="admin-environment"><span /> 開發環境</span><button className="admin-user-chip" type="button" onClick={onLogout}><span>{user.displayName.slice(0, 1)}</span> {user.displayName} <LogOut size={15} /></button></div></header>
        {loading ? <div className="admin-loading">正在載入資料…</div> : (
          <>
            {section === 'overview' && <OverviewPanel data={data} onSelect={selectSection} />}
            {section === 'games' && <GamesPanel data={data} form={form} setForm={setForm} onAdd={addGame} onToggle={toggleGame} />}
            {section === 'members' && <MembersPanel data={data} adjustments={adjustments} setAdjustments={setAdjustments} onAdjust={adjustPoints} />}
            {section === 'referrals' && <ReferralsPanel data={data} />}
            {section === 'banners' && <BannersPanel data={data} form={bannerForm} setForm={setBannerForm} onAdd={addBanner} onToggle={toggleBanner} />}
          </>
        )}
        <div className="admin-footer-note"><ShieldCheck size={14} /> 點數異動將寫入會員帳本；推薦獎勵規則目前尚未設定。</div>
      </main>
    </div>
  )
}

function OverviewPanel({ data, onSelect }) {
  const totals = data?.totals || {}
  const metrics = [
    { title: '平台會員', value: totals.members || 0, icon: Users, color: 'blue' },
    { title: '流通遊戲點數', value: formatPoints(totals.pointsInCirculation), icon: Coins, color: 'gold' },
    { title: '遊戲目錄', value: totals.games || 0, icon: Gamepad2, color: 'purple' },
    { title: '待設定推薦紀錄', value: totals.pendingReferrals || 0, icon: Gift, color: 'coral' },
  ]
  return (
    <div className="admin-content">
      <div className="admin-welcome"><div><span className="eyebrow eyebrow-dark">CONTROL CENTER</span><h2>平台營運總覽</h2><p>金探吉遊戲平台的會員與內容管理。</p></div><div className="admin-welcome-icon"><LayoutDashboard size={31} /></div></div>
      <div className="metric-grid">{metrics.map(({ title, value, icon: Icon, color }) => <article className="metric-card" key={title}><span className={`metric-icon ${color}`}><Icon size={20} /></span><span>{title}</span><strong>{value}</strong></article>)}</div>
      <div className="admin-lower-grid">
        <section className="admin-card"><div className="admin-card-heading"><div><h3>快速管理</h3><p>常用的營運工具</p></div></div><div className="quick-actions"><button type="button" onClick={() => onSelect('games')}><Gamepad2 size={18} /><span><strong>管理遊戲目錄</strong><small>新增遊戲並設定上架狀態</small></span><ArrowRight size={16} /></button><button type="button" onClick={() => onSelect('members')}><Coins size={18} /><span><strong>會員點數管理</strong><small>查詢會員並記錄點數異動</small></span><ArrowRight size={16} /></button><button type="button" onClick={() => onSelect('banners')}><Ticket size={18} /><span><strong>管理活動橫幅</strong><small>更新大廳的公告活動</small></span><ArrowRight size={16} /></button></div></section>
        <section className="admin-card setup-card"><div className="setup-mark"><ShieldCheck size={22} /></div><h3>平台建置狀態</h3><p>網站與會員、點數帳本、推薦追蹤及管理權限骨架已建立。</p><div className="setup-status"><span><i /> 會員／後台登入</span><span><i /> 開發測試點數</span><span className="pending"><i /> 真實遊戲與金流串接</span></div></section>
      </div>
    </div>
  )
}

function GamesPanel({ data, form, setForm, onAdd, onToggle }) {
  const games = data?.games || []
  return (
    <div className="admin-content">
      <section className="admin-card">
        <div className="admin-card-heading"><div><h3>新增遊戲目錄</h3><p>此處先管理展示資料；遊戲供應商尚未串接，不能直接啟動遊戲。</p></div></div>
        <form className="admin-inline-form game-form" onSubmit={onAdd}>
          <label>遊戲名稱<input required minLength="2" maxLength="80" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="輸入遊戲名稱" /></label>
          <label>遊戲分類<select value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })}>{categoryInfo.slice(1).map((category) => <option key={category.name}>{category.name}</option>)}</select></label>
          <label>供應商（選填）<input maxLength="80" value={form.provider} onChange={(event) => setForm({ ...form, provider: event.target.value })} placeholder="供應商名稱" /></label>
          <button className="button button-navy" type="submit">新增遊戲 <ArrowRight size={15} /></button>
        </form>
      </section>
      <section className="admin-card table-card">
        <div className="admin-card-heading"><div><h3>遊戲列表</h3><p>共 {games.length} 款目錄項目</p></div><span className="table-status-hint">上架項目仍需完成供應商串接</span></div>
        {games.length ? <div className="responsive-table"><table><thead><tr><th>遊戲名稱</th><th>分類</th><th>供應商</th><th>狀態</th><th>管理</th></tr></thead><tbody>{games.map((game) => <tr key={game.id}><td><span className="table-game-icon"><Gamepad2 size={17} /></span><strong>{game.name}</strong></td><td>{game.category}</td><td>{game.provider || '尚未設定'}</td><td><span className={`table-pill ${game.enabled ? 'is-live' : ''}`}>{game.enabled ? '展示中' : '未上架'}</span></td><td><button className={`table-action ${game.enabled ? 'deactivate' : ''}`} type="button" onClick={() => onToggle(game)}>{game.enabled ? '下架' : '上架'}</button></td></tr>)}</tbody></table></div> : <div className="table-empty"><Gamepad2 size={25} /><strong>目前沒有遊戲目錄項目</strong><span>遊戲供應商串接後，可在此建立遊戲清單。</span></div>}
      </section>
    </div>
  )
}

function MembersPanel({ data, adjustments, setAdjustments, onAdjust }) {
  const members = data?.members || []
  return (
    <div className="admin-content">
      <section className="admin-card table-card">
        <div className="admin-card-heading"><div><h3>會員與點數帳本</h3><p>顯示最近 100 位會員；每次異動須填寫原因並保留帳本紀錄。</p></div><span className="member-count"><Users size={15} /> {members.length} 位會員</span></div>
        {members.length ? <div className="responsive-table"><table><thead><tr><th>會員</th><th>推薦碼</th><th>目前點數</th><th>異動點數</th><th>異動原因</th><th>操作</th></tr></thead><tbody>{members.map((member) => {
          const adjustment = adjustments[member.id] || {}
          return <tr key={member.id}><td><div className="member-table-info"><span>{member.displayName.slice(0, 1)}</span><div><strong>{member.displayName}</strong><small>{member.email}</small></div></div></td><td><code>{member.referralCode}</code></td><td><strong>{formatPoints(member.points)}</strong></td><td><input aria-label={`${member.displayName} 異動點數`} type="number" step="1" value={adjustment.amount || ''} onChange={(event) => setAdjustments({ ...adjustments, [member.id]: { ...adjustment, amount: event.target.value } })} placeholder="+ / -" /></td><td><input aria-label={`${member.displayName} 異動原因`} value={adjustment.description || ''} onChange={(event) => setAdjustments({ ...adjustments, [member.id]: { ...adjustment, description: event.target.value } })} placeholder="必填" /></td><td><button className="table-action" type="button" onClick={() => onAdjust(member)}>確認異動</button></td></tr>
        })}</tbody></table></div> : <div className="table-empty"><Users size={25} /><strong>還沒有會員</strong><span>會員完成註冊後會顯示於此。</span></div>}
      </section>
    </div>
  )
}

function ReferralsPanel({ data }) {
  const referrals = data?.referrals || []
  return (
    <div className="admin-content">
      <section className="admin-card table-card">
        <div className="admin-card-heading"><div><h3>會員推薦紀錄</h3><p>只追蹤推薦關係，不會自動發放獎勵點數；規則待確認後再接續。</p></div><span className="member-count"><Gift size={15} /> {referrals.length} 筆紀錄</span></div>
        {referrals.length ? <div className="responsive-table"><table><thead><tr><th>推薦人</th><th>新會員</th><th>建立時間</th><th>獎勵狀態</th></tr></thead><tbody>{referrals.map((referral) => <tr key={referral.id}><td>{referral.referrerEmail}</td><td>{referral.invitedEmail}</td><td>{new Date(`${referral.created_at?.replace(' ', 'T') || referral.createdAt?.replace(' ', 'T')}Z`).toLocaleString('zh-TW')}</td><td><span className="table-pill">規則待設定</span></td></tr>)}</tbody></table></div> : <div className="table-empty"><Gift size={25} /><strong>目前沒有推薦紀錄</strong><span>會員使用推薦碼註冊後，追蹤資料會顯示於此。</span></div>}
      </section>
    </div>
  )
}

function BannersPanel({ data, form, setForm, onAdd, onToggle }) {
  const banners = data?.banners || []
  return (
    <div className="admin-content">
      <section className="admin-card">
        <div className="admin-card-heading"><div><h3>新增大廳活動公告</h3><p>建立後會顯示在遊戲大廳公告列。</p></div></div>
        <form className="admin-inline-form banner-form" onSubmit={onAdd}>
          <label>活動標題<input required minLength="2" maxLength="100" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="公告標題" /></label>
          <label>副標題<input maxLength="180" value={form.subtitle} onChange={(event) => setForm({ ...form, subtitle: event.target.value })} placeholder="補充說明（選填）" /></label>
          <button className="button button-navy" type="submit">建立公告 <ArrowRight size={15} /></button>
        </form>
      </section>
      <section className="admin-card table-card"><div className="admin-card-heading"><div><h3>活動公告</h3><p>開啟中的公告會顯示在前台。</p></div></div>
        {banners.length ? <div className="banner-admin-list">{banners.map((banner) => <div className="banner-admin-row" key={banner.id}><span className="banner-admin-icon"><Ticket size={18} /></span><span><strong>{banner.title}</strong><small>{banner.subtitle || '未設定副標題'}</small></span><span className={`table-pill ${banner.enabled ? 'is-live' : ''}`}>{banner.enabled ? '顯示中' : '已隱藏'}</span><button className="table-action" type="button" onClick={() => onToggle(banner)}>{banner.enabled ? '隱藏' : '顯示'}</button></div>)}</div> : <div className="table-empty"><Ticket size={25} /><strong>尚未建立公告</strong><span>可使用上方表單新增。</span></div>}
      </section>
    </div>
  )
}

export default App
