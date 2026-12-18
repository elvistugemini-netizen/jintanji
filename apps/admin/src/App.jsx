import { useCallback, useEffect, useState } from 'react'
import {
  ArrowRight,
  Ban,
  CheckCircle2,
  Coins,
  CreditCard,
  ExternalLink,
  Gamepad2,
  Gift,
  LayoutDashboard,
  LogOut,
  Megaphone,
  MessageSquare,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  ScrollText,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  Ticket,
  Trash2,
  UserPlus,
  Users,
  Webhook,
  X,
} from 'lucide-react'
import { api, formatDate, formatDateTime, formatPoints, officialUrl, playerUrl } from '@shared/api'
import { Dialog, EmptyState, Field, Spinner, useToast } from '@shared/ui'

const categories = ['公道伯', '捕魚', '電子', '棋牌', '街機', '新品']

const navItems = [
  { id: 'overview', label: '營運總覽', icon: LayoutDashboard, group: '營運' },
  { id: 'games', label: '遊戲目錄', icon: Gamepad2, group: '內容管理' },
  { id: 'banners', label: '活動公告', icon: Ticket, group: '內容管理' },
  { id: 'chat', label: '聊天管理', icon: MessageSquare, group: '內容管理' },
  { id: 'members', label: '會員管理', icon: Users, group: '會員與帳務' },
  { id: 'bonuses', label: '儲值彩金', icon: Sparkles, group: '會員與帳務' },
  { id: 'gash', label: 'GASH 儲值', icon: CreditCard, group: '會員與帳務' },
  { id: 'referrals', label: '推薦紀錄', icon: Gift, group: '會員與帳務' },
  { id: 'callbacks', label: '金流回調', icon: Webhook, group: '系統' },
  { id: 'logs', label: '操作紀錄', icon: ScrollText, group: '系統' },
  { id: 'settings', label: '系統設定', icon: Settings, group: '系統' },
]

const emptyGameForm = {
  name: '',
  category: '電子',
  provider: '',
  artwork: '',
  launchUrl: '',
  description: '',
}

function App() {
  const [user, setUser] = useState(null)
  const [booting, setBooting] = useState(true)
  const [section, setSection] = useState('overview')
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [memberQuery, setMemberQuery] = useState('')
  const [memberPage, setMemberPage] = useState(1)
  const { notify, toast } = useToast()

  useEffect(() => {
    let active = true
    api('/api/me')
      .then(({ user: account }) => {
        if (active && account?.role === 'admin') setUser(account)
      })
      .catch(() => {})
      .finally(() => {
        if (active) setBooting(false)
      })
    return () => { active = false }
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      if (section === 'overview') {
        setData(await api('/api/admin/overview'))
      } else if (section === 'games') {
        setData(await api('/api/admin/games'))
      } else if (section === 'members') {
        setData(await api(`/api/admin/members?q=${encodeURIComponent(memberQuery)}&page=${memberPage}&limit=30`))
      } else if (section === 'bonuses') {
        setData(await api('/api/admin/deposit-bonus'))
      } else if (section === 'chat') {
        const [messages, broadcasts] = await Promise.all([
          api('/api/admin/chat/messages'),
          api('/api/admin/chat/broadcasts'),
        ])
        setData({ ...messages, broadcasts: broadcasts.broadcasts })
      } else if (section === 'banners') {
        setData(await api('/api/admin/banners'))
      } else if (section === 'callbacks') {
        setData(await api('/api/admin/payment-callbacks'))
      } else if (section === 'gash') {
        setData(await api('/api/admin/gash/orders'))
      } else if (section === 'referrals') {
        setData(await api('/api/admin/referrals'))
      } else if (section === 'logs') {
        setData(await api('/api/admin/audit-logs'))
      } else if (section === 'settings') {
        const [settings, staff] = await Promise.all([
          api('/api/admin/settings'),
          api('/api/admin/staff'),
        ])
        setData({ ...settings, staff: staff.staff })
      }
    } catch (error) {
      notify(error.message)
      if (error.status === 401 || error.status === 403) setUser(null)
    } finally {
      setLoading(false)
    }
  }, [section, memberQuery, memberPage, notify])

  useEffect(() => {
    if (user) load()
  }, [user, load])

  async function handleLogout() {
    try {
      await api('/api/auth/logout', { method: 'POST' })
    } catch {
      // 忽略登出 API 錯誤，仍清除前端狀態。
    }
    setUser(null)
    setData(null)
  }

  function selectSection(next) {
    setSection(next)
    setData(null)
    if (next !== 'members') {
      setMemberQuery('')
      setMemberPage(1)
    }
  }

  if (booting) {
    return (
      <div className="ad-boot">
        <img src="/assets/kingtanji-brand.png" alt="金探吉" />
        <Spinner label="正在確認工作人員登入狀態…" />
      </div>
    )
  }

  if (!user) {
    return (
      <>
        <LoginScreen
          notify={notify}
          onAuthenticated={(account) => {
            setUser(account)
            notify(`歡迎回來，${account.displayName}`)
          }}
        />
        {toast}
      </>
    )
  }

  const heading = navItems.find((item) => item.id === section)?.label || ''
  const groups = [...new Set(navItems.map((item) => item.group))]

  return (
    <div className="ad-shell">
      <aside className="ad-sidebar">
        <div className="ad-brand">
          <img src="/assets/kingtanji-brand.png" alt="金探吉" />
          <span>後台管理系統</span>
        </div>
        {groups.map((group) => (
          <div className="ad-nav-group" key={group}>
            <span className="ad-nav-label">{group}</span>
            <nav>
              {navItems.filter((item) => item.group === group).map(({ id, label, icon: Icon }) => (
                <button
                  type="button"
                  key={id}
                  className={section === id ? 'active' : ''}
                  onClick={() => selectSection(id)}
                >
                  <Icon size={17} />{label}
                </button>
              ))}
            </nav>
          </div>
        ))}
        <div className="ad-sidebar-foot">
          <span className="ad-avatar">{user.displayName.slice(0, 1)}</span>
          <span className="ad-sidebar-user">
            <strong>{user.displayName}</strong>
            <small>系統管理員</small>
          </span>
          <button type="button" onClick={handleLogout} aria-label="登出"><LogOut size={16} /></button>
        </div>
      </aside>

      <div className="ad-main">
        <header className="ad-topbar">
          <div>
            <span className="ad-env"><CheckCircle2 size={13} /> {import.meta.env.DEV ? '開發環境' : '正式環境'}</span>
            <h1>{heading}</h1>
          </div>
          <div className="ad-topbar-actions">
            <a className="ad-text-link" href={playerUrl} target="_blank" rel="noreferrer"><Gamepad2 size={14} /> 開啟前台</a>
            <a className="ad-text-link" href={officialUrl} target="_blank" rel="noreferrer"><ExternalLink size={14} /> 官方網站</a>
            <button className="ad-refresh" type="button" onClick={load} title="重新整理">
              <RefreshCw size={15} />
            </button>
          </div>
        </header>

        <main className="ad-content">
          {loading && !data ? (
            <div className="ad-loading"><Spinner /></div>
          ) : (
            <>
              {section === 'overview' && <OverviewPanel data={data} onSelect={selectSection} />}
              {section === 'games' && <GamesPanel data={data} reload={load} notify={notify} />}
              {section === 'members' && (
                <MembersPanel
                  data={data}
                  reload={load}
                  notify={notify}
                  query={memberQuery}
                  setQuery={(value) => { setMemberQuery(value); setMemberPage(1) }}
                  page={memberPage}
                  setPage={setMemberPage}
                />
              )}
              {section === 'banners' && <BannersPanel data={data} reload={load} notify={notify} />}
              {section === 'chat' && <ChatPanel data={data} reload={load} notify={notify} />}
              {section === 'bonuses' && <DepositBonusPanel data={data} reload={load} notify={notify} />}
              {section === 'referrals' && <ReferralsPanel data={data} />}
              {section === 'gash' && <GashPanel data={data} reload={load} notify={notify} />}
              {section === 'callbacks' && <CallbacksPanel data={data} notify={notify} />}
              {section === 'logs' && <LogsPanel data={data} />}
              {section === 'settings' && <SettingsPanel data={data} reload={load} notify={notify} />}
            </>
          )}
        </main>
      </div>
      {toast}
    </div>
  )
}

function LoginScreen({ onAuthenticated, notify }) {
  const [form, setForm] = useState({ email: '', password: '' })
  const [busy, setBusy] = useState(false)

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    try {
      const { user: account } = await api('/api/auth/login', { method: 'POST', body: JSON.stringify(form) })
      if (account.role !== 'admin') {
        await api('/api/auth/logout', { method: 'POST' })
        notify('此帳號沒有後台權限，請使用工作人員帳號登入。')
        return
      }
      onAuthenticated(account)
    } catch (error) {
      notify(error.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="ad-login">
      <div className="ad-login-panel">
        <img src="/assets/kingtanji-brand.png" alt="金探吉" />
        <h1>後台管理系統</h1>
        <p>提供工作人員管理遊戲目錄、活動公告、會員點數與營運紀錄。此系統僅限授權人員使用。</p>
        <ul>
          <li><Gamepad2 size={15} /> 遊戲新增、上下架與啟動網址設定</li>
          <li><Users size={15} /> 會員查詢、點數異動與帳本</li>
          <li><ScrollText size={15} /> 所有管理操作皆留存紀錄</li>
        </ul>
        <a href={officialUrl}>回官方網站 <ArrowRight size={13} /></a>
      </div>
      <div className="ad-login-card">
        <span className="ad-login-eyebrow">STAFF ONLY</span>
        <h2>工作人員登入</h2>
        <form onSubmit={submit}>
          <Field label="電子郵件">
            <input required type="email" autoComplete="username" value={form.email}
              onChange={(event) => setForm({ ...form, email: event.target.value })} placeholder="staff@example.com" />
          </Field>
          <Field label="密碼">
            <input required type="password" autoComplete="current-password" value={form.password}
              onChange={(event) => setForm({ ...form, password: event.target.value })} placeholder="輸入密碼" />
          </Field>
          <button className="ktj-button ktj-button-navy ktj-button-block" type="submit" disabled={busy}>
            {busy ? '驗證中…' : '登入後台'} <ArrowRight size={15} />
          </button>
        </form>
        <p className="ad-login-note"><ShieldCheck size={14} /> 登入行為與管理操作都會記錄在操作紀錄中。</p>
      </div>
    </div>
  )
}

function OverviewPanel({ data, onSelect }) {
  const totals = data?.totals || {}
  const settings = data?.settings || {}
  const metrics = [
    { label: '平台會員', value: formatPoints(totals.members), icon: Users, tone: 'blue', target: 'members' },
    { label: '今日註冊', value: formatPoints(totals.membersToday), icon: UserPlus, tone: 'green', target: 'members' },
    { label: '流通遊戲點數', value: formatPoints(totals.pointsInCirculation), icon: Coins, tone: 'gold', target: 'members' },
    { label: '上架／總遊戲', value: `${totals.gamesEnabled || 0} / ${totals.games || 0}`, icon: Gamepad2, tone: 'purple', target: 'games' },
    { label: '待設定推薦', value: formatPoints(totals.pendingReferrals), icon: Gift, tone: 'coral', target: 'referrals' },
    { label: '有效登入', value: formatPoints(totals.activeSessions), icon: ShieldCheck, tone: 'blue', target: 'members' },
    { label: '今日測試儲值', value: formatPoints(totals.topupsToday), icon: Coins, tone: 'gold', target: 'members' },
  ]

  return (
    <div className="ad-stack">
      <section className="ad-welcome">
        <div>
          <span className="ad-eyebrow">CONTROL CENTER</span>
          <h2>平台營運總覽</h2>
          <p>金探吉三個平台的會員、內容與帳務狀態都在這裡管理。</p>
        </div>
        <div className="ad-welcome-status">
          <span className={`ktj-pill ${settings.maintenanceMode === '1' ? 'ktj-pill-warn' : 'ktj-pill-live'}`}>
            <Power size={11} /> {settings.maintenanceMode === '1' ? '維護模式開啟' : '平台營運中'}
          </span>
          <button className="ad-link-button" type="button" onClick={() => onSelect('settings')}>調整系統設定 <ArrowRight size={13} /></button>
        </div>
      </section>

      <div className="ad-metrics">
        {metrics.map(({ label, value, icon: Icon, tone, target }) => (
          <button className="ad-metric" type="button" key={label} onClick={() => onSelect(target)}>
            <span className={`ad-metric-icon ${tone}`}><Icon size={18} /></span>
            <span className="ad-metric-label">{label}</span>
            <strong>{value}</strong>
          </button>
        ))}
      </div>

      <div className="ad-grid-2">
        <section className="ad-card">
          <div className="ad-card-head">
            <div><h3>快速管理</h3><p>常用營運工作</p></div>
          </div>
          <div className="ad-quick">
            <button type="button" onClick={() => onSelect('games')}>
              <Gamepad2 size={17} /><span><strong>新增或上架遊戲</strong><small>維護前台大廳的遊戲目錄</small></span><ArrowRight size={15} />
            </button>
            <button type="button" onClick={() => onSelect('members')}>
              <Coins size={17} /><span><strong>會員點數異動</strong><small>查詢會員並留下調整原因</small></span><ArrowRight size={15} />
            </button>
            <button type="button" onClick={() => onSelect('banners')}>
              <Ticket size={17} /><span><strong>更新活動公告</strong><small>同步前台與官網的活動訊息</small></span><ArrowRight size={15} />
            </button>
          </div>
        </section>

        <section className="ad-card">
          <div className="ad-card-head">
            <div><h3>最近操作</h3><p>最新 8 筆管理紀錄</p></div>
            <button className="ad-link-button" type="button" onClick={() => onSelect('logs')}>全部紀錄</button>
          </div>
          {(data?.recentLogs || []).length === 0 ? (
            <p className="ad-muted">尚無管理操作紀錄。</p>
          ) : (
            <ul className="ad-log-list">
              {data.recentLogs.map((log) => (
                <li key={log.id}>
                  <span className="ad-log-dot" />
                  <span className="ad-log-copy">
                    <strong>{log.action}</strong>
                    <small>{log.actorEmail} · {formatDateTime(log.createdAt)}</small>
                  </span>
                  {log.detail && <span className="ad-log-detail">{log.detail}</span>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}

function GamesPanel({ data, reload, notify }) {
  const games = data?.games || []
  const [form, setForm] = useState(emptyGameForm)
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState(null)
  const [busy, setBusy] = useState(false)

  function updateForm(key, value) {
    setForm((current) => ({ ...current, [key]: value }))
  }

  async function createGame(event) {
    event.preventDefault()
    setBusy(true)
    try {
      await api('/api/admin/games', { method: 'POST', body: JSON.stringify(form) })
      notify('遊戲已加入目錄，預設為未上架狀態。')
      setForm(emptyGameForm)
      setShowForm(false)
      reload()
    } catch (error) {
      notify(error.message)
    } finally {
      setBusy(false)
    }
  }

  async function toggleGame(game) {
    try {
      await api(`/api/admin/games/${game.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: !game.enabled }),
      })
      notify(`${game.name} 已${game.enabled ? '下架' : '上架'}`)
      reload()
    } catch (error) {
      notify(error.message)
    }
  }

  async function deleteGame(game) {
    if (!window.confirm(`確定要刪除「${game.name}」嗎？此操作無法復原。`)) return
    try {
      await api(`/api/admin/games/${game.id}`, { method: 'DELETE' })
      notify('遊戲已刪除')
      reload()
    } catch (error) {
      notify(error.message)
    }
  }

  async function saveGame(event) {
    event.preventDefault()
    setBusy(true)
    try {
      await api(`/api/admin/games/${editing.id}`, { method: 'PATCH', body: JSON.stringify(editing) })
      notify('遊戲資料已更新')
      setEditing(null)
      reload()
    } catch (error) {
      notify(error.message)
    } finally {
      setBusy(false)
    }
  }

  async function syncCatalog() {
    setBusy(true)
    try {
      const { count } = await api('/api/admin/games/sync', { method: 'POST' })
      notify(`已同步 ${formatPoints(count)} 款 PGA 遊戲`)
      reload()
    } catch (error) {
      notify(error.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="ad-stack">
      <section className="ad-card">
        <div className="ad-card-head">
          <div><h3>遊戲目錄</h3><p>共 {games.length} 款；上架後會出現在前台遊戲大廳。</p></div>
          <div className="ad-head-actions">
            <button className="ad-row-button" type="button" onClick={syncCatalog} disabled={busy}>
              <RefreshCw size={13} /> 同步 PGA 目錄
            </button>
            <button className="ktj-button ktj-button-navy ktj-button-small" type="button" onClick={() => setShowForm((open) => !open)}>
              {showForm ? <X size={14} /> : <Plus size={14} />} {showForm ? '取消新增' : '新增遊戲'}
            </button>
          </div>
        </div>
        {showForm && (
          <form className="ad-form-grid" onSubmit={createGame}>
            <Field label="遊戲名稱">
              <input required minLength="2" maxLength="80" value={form.name} onChange={(event) => updateForm('name', event.target.value)} placeholder="例：公道伯財神" />
            </Field>
            <Field label="遊戲分類">
              <select value={form.category} onChange={(event) => updateForm('category', event.target.value)}>
                {categories.map((category) => <option key={category}>{category}</option>)}
              </select>
            </Field>
            <Field label="供應商">
              <input maxLength="80" value={form.provider} onChange={(event) => updateForm('provider', event.target.value)} placeholder="例：ATG" />
            </Field>
            <Field label="遊戲圖示網址" hint="可填 /assets/games/... 或外部圖片網址。">
              <input maxLength="300" value={form.artwork} onChange={(event) => updateForm('artwork', event.target.value)} placeholder="/assets/games/slots/0001.png" />
            </Field>
            <Field label="遊戲啟動網址" hint="供應商提供的遊戲入口；留空則前台顯示尚未串接。">
              <input maxLength="500" value={form.launchUrl} onChange={(event) => updateForm('launchUrl', event.target.value)} placeholder="https://provider.example/game/..." />
            </Field>
            <Field label="遊戲說明">
              <textarea maxLength="400" value={form.description} onChange={(event) => updateForm('description', event.target.value)} placeholder="提供給前台的簡短說明" />
            </Field>
            <div className="ad-form-actions">
              <button className="ktj-button ktj-button-gold" type="submit" disabled={busy}>建立遊戲</button>
            </div>
          </form>
        )}
      </section>

      <section className="ad-card ad-table-card">
        {games.length === 0 ? (
          <EmptyState icon={<Gamepad2 size={28} />} title="目前沒有遊戲" description="新增遊戲並上架後，前台大廳就會出現。開發環境也可執行 npm run seed:demo 寫入展示資料。" />
        ) : (
          <div className="ad-table-wrap">
            <table className="ad-table">
              <thead>
                <tr><th>遊戲</th><th>分類</th><th>供應商</th><th>啟動</th><th>狀態</th><th className="ad-col-actions">管理</th></tr>
              </thead>
              <tbody>
                {games.map((game) => (
                  <tr key={game.id}>
                    <td>
                      <div className="ad-game-cell">
                        <span className="ad-game-thumb">
                          {game.artwork ? <img src={game.artwork} alt="" loading="lazy" /> : <Gamepad2 size={16} />}
                        </span>
                        <div><strong>{game.name}</strong><small>#{game.id} · 排序 {game.sortOrder}</small></div>
                      </div>
                    </td>
                    <td>{game.category}</td>
                    <td>{game.provider || '—'}</td>
                    <td>{game.launchUrl ? <span className="ktj-pill ktj-pill-live">已設定</span> : <span className="ktj-pill ktj-pill-off">未串接</span>}</td>
                    <td><span className={`ktj-pill ${game.enabled ? 'ktj-pill-live' : 'ktj-pill-off'}`}>{game.enabled ? '上架中' : '未上架'}</span></td>
                    <td>
                      <div className="ad-row-actions">
                        <button className="ad-row-button" type="button" onClick={() => setEditing({ ...game })}><Pencil size={13} /> 編輯</button>
                        <button className={`ad-row-button ${game.enabled ? 'is-danger' : ''}`} type="button" onClick={() => toggleGame(game)}>
                          <Power size={13} /> {game.enabled ? '下架' : '上架'}
                        </button>
                        <button className="ad-row-button is-danger" type="button" aria-label={`刪除 ${game.name}`} onClick={() => deleteGame(game)}><Trash2 size={13} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {editing && (
        <Dialog title="編輯遊戲" eyebrow={`GAME #${editing.id}`} onClose={() => setEditing(null)} wide>
          <form className="ad-form-grid" onSubmit={saveGame}>
            <Field label="遊戲名稱">
              <input required minLength="2" maxLength="80" value={editing.name} onChange={(event) => setEditing({ ...editing, name: event.target.value })} />
            </Field>
            <Field label="遊戲分類">
              <select value={editing.category} onChange={(event) => setEditing({ ...editing, category: event.target.value })}>
                {categories.map((category) => <option key={category}>{category}</option>)}
              </select>
            </Field>
            <Field label="供應商">
              <input maxLength="80" value={editing.provider} onChange={(event) => setEditing({ ...editing, provider: event.target.value })} />
            </Field>
            <Field label="遊戲圖示網址">
              <input maxLength="300" value={editing.artwork} onChange={(event) => setEditing({ ...editing, artwork: event.target.value })} />
            </Field>
            <Field label="遊戲啟動網址">
              <input maxLength="500" value={editing.launchUrl} onChange={(event) => setEditing({ ...editing, launchUrl: event.target.value })} />
            </Field>
            <Field label="排序" hint="數字越小越前面。">
              <input type="number" step="1" value={editing.sortOrder} onChange={(event) => setEditing({ ...editing, sortOrder: Number(event.target.value) })} />
            </Field>
            <Field label="遊戲說明">
              <textarea maxLength="400" value={editing.description} onChange={(event) => setEditing({ ...editing, description: event.target.value })} />
            </Field>
            <div className="ad-form-actions">
              <button className="ktj-button ktj-button-outline" type="button" onClick={() => setEditing(null)}>取消</button>
              <button className="ktj-button ktj-button-navy" type="submit" disabled={busy}>儲存變更</button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  )
}

function MembersPanel({ data, reload, notify, query, setQuery, page, setPage }) {
  const members = data?.members || []
  const total = data?.total || 0
  const limit = data?.limit || 30
  const totalPages = Math.max(1, Math.ceil(total / limit))
  const [draft, setDraft] = useState(query)
  const [detail, setDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [adjustment, setAdjustment] = useState({ amount: '', description: '' })
  const [phoneDraft, setPhoneDraft] = useState('')
  const [vipLevel, setVipLevel] = useState(1)
  const [bonusTarget, setBonusTarget] = useState(null)
  const [bonusForm, setBonusForm] = useState({ points: '', description: '' })
  const [busy, setBusy] = useState(false)

  async function openDetail(memberId) {
    setDetail({ id: memberId })
    setPhoneDraft('')
    setDetailLoading(true)
    try {
      const response = await api(`/api/admin/members/${memberId}`)
      setDetail({ ...response, id: memberId })
      setVipLevel(response.member?.vipLevel || 1)
    } catch (error) {
      notify(error.message)
      setDetail(null)
    } finally {
      setDetailLoading(false)
    }
  }

  async function submitAdjustment(event) {
    event.preventDefault()
    setBusy(true)
    try {
      await api(`/api/admin/members/${detail.member.id}/points`, {
        method: 'POST',
        body: JSON.stringify({ amount: Number(adjustment.amount), description: adjustment.description }),
      })
      notify('點數異動已完成並寫入帳本。')
      setAdjustment({ amount: '', description: '' })
      await openDetail(detail.member.id)
      reload()
    } catch (error) {
      notify(error.message)
    } finally {
      setBusy(false)
    }
  }

  // 列表快速設定 VIP 等級（與會員明細的「更新 VIP」同一個 API）。
  async function setMemberVip(member, vipLevel) {
    try {
      await api(`/api/admin/members/${member.id}/vip`, { method: 'PATCH', body: JSON.stringify({ vipLevel }) })
      notify(`${member.displayName} 已設為 ${vipLevel >= 6 ? 'VVIP' : `VIP${vipLevel}`}`)
      reload()
    } catch (error) {
      notify(error.message)
    }
  }

  // 列表快速設定帳號狀態：正常／停權／關閉帳號（停權與關閉都會立即登出該會員）。
  async function setMemberStatus(member, status) {
    if (status === 'suspended' && !window.confirm(`停權後「${member.displayName}」將被立即登出且無法登入，確定要停權嗎？`)) return
    if (status === 'closed' && !window.confirm(`關閉帳號後「${member.displayName}」將無法登入，確定要關閉嗎？`)) return
    try {
      await api(`/api/admin/members/${member.id}`, { method: 'PATCH', body: JSON.stringify({ status }) })
      notify(status === 'active' ? '會員已恢復正常' : status === 'suspended' ? '會員已停權' : '會員帳號已關閉')
      reload()
      if (detail?.id === member.id) await openDetail(member.id)
    } catch (error) {
      notify(error.message)
    }
  }

  // 直接派彩金：寫入獨立帳本類型 admin_bonus，方便與一般點數異動區分。
  async function submitBonus(event) {
    event.preventDefault()
    setBusy(true)
    try {
      await api(`/api/admin/members/${bonusTarget.id}/bonus`, {
        method: 'POST',
        body: JSON.stringify({ points: Number(bonusForm.points), description: bonusForm.description }),
      })
      notify(`已派彩金 +${formatPoints(Number(bonusForm.points))} 點給 ${bonusTarget.displayName}`)
      setBonusTarget(null)
      setBonusForm({ points: '', description: '' })
      if (detail?.id === bonusTarget.id) await openDetail(bonusTarget.id)
      reload()
    } catch (error) {
      notify(error.message)
    } finally {
      setBusy(false)
    }
  }

  const statusLabels = { active: '正常', suspended: '已停權', closed: '已關閉' }

  // 簡訊登入的前置條件：由客服在這裡綁定手機（送空字串代表解除綁定）。
  async function submitPhone(event) {
    event.preventDefault()
    setBusy(true)
    try {
      const result = await api(`/api/admin/members/${detail.member.id}/phone`, {
        method: 'PATCH',
        body: JSON.stringify({ phone: phoneDraft }),
      })
      const reward = result.reward || null
      if (!phoneDraft.trim()) {
        notify('已解除手機綁定')
      } else if (reward?.bonusGranted || reward?.vipUpgraded) {
        const parts = [reward.bonusGranted ? `自動派點 +${formatPoints(reward.pointsAwarded)} 點` : '', reward.vipUpgraded ? `升級 ${reward.vipLabel}` : ''].filter(Boolean)
        notify(`手機已綁定，${parts.join('、')}`)
      } else {
        notify('手機已綁定，該會員可用簡訊驗證碼登入。')
      }
      setPhoneDraft('')
      await openDetail(detail.member.id)
      reload()
    } catch (error) {
      notify(error.message)
    } finally {
      setBusy(false)
    }
  }

  // VIP 等級由後台設定：手機綁定的自動升級規則在「系統設定」，這裡是單一會員手動調整。
  async function submitVip(event) {
    event.preventDefault()
    setBusy(true)
    try {
      await api(`/api/admin/members/${detail.member.id}/vip`, {
        method: 'PATCH',
        body: JSON.stringify({ vipLevel: Number(vipLevel) }),
      })
      notify('VIP 等級已更新')
      await openDetail(detail.member.id)
      reload()
    } catch (error) {
      notify(error.message)
    } finally {
      setBusy(false)
    }
  }

  // 客服補發：清除已領取註記，該會員下次綁定手機可再領一次自動派點。
  async function resetPhoneBonus() {
    if (!window.confirm('重設後，該會員下次綁定手機可再領一次自動派點。確定要重設嗎？')) return
    setBusy(true)
    try {
      await api(`/api/admin/members/${detail.member.id}/phone-bonus/reset`, { method: 'POST' })
      notify('已重設手機綁定獎勵狀態')
      await openDetail(detail.member.id)
    } catch (error) {
      notify(error.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="ad-stack">
      <section className="ad-card">
        <div className="ad-card-head">
          <div><h3>會員查詢</h3><p>共 {formatPoints(total)} 位會員，可依暱稱或電子郵件搜尋。</p></div>
          <form className="ad-search" onSubmit={(event) => { event.preventDefault(); setQuery(draft) }}>
            <Search size={15} />
            <input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="搜尋會員" aria-label="搜尋會員" />
            <button type="submit">搜尋</button>
          </form>
        </div>
        {members.length === 0 ? (
          <EmptyState icon={<Users size={28} />} title="找不到會員" description="調整搜尋條件，或等待會員完成註冊。" />
        ) : (
          <div className="ad-table-wrap">
            <table className="ad-table">
              <thead>
                <tr><th>會員</th><th>VIP</th><th>推薦碼</th><th>點數</th><th>狀態</th><th>加入時間</th><th className="ad-col-actions">管理</th></tr>
              </thead>
              <tbody>
                {members.map((member) => (
                  <tr key={member.id}>
                    <td>
                      <div className="ad-member-cell">
                        <span className="ad-avatar small">{member.displayName.slice(0, 1)}</span>
                        <div>
                          <strong>{member.displayName}</strong>
                          <small>{member.email}</small>
                          {member.phoneMasked && <small>手機 {member.phoneMasked}</small>}
                        </div>
                      </div>
                    </td>
                    <td>
                      <select
                        className="ad-inline-select"
                        value={member.vipLevel}
                        aria-label={`設定 ${member.displayName} 的 VIP 等級`}
                        onChange={(event) => setMemberVip(member, Number(event.target.value))}
                      >
                        {[1, 2, 3, 4, 5, 6].map((level) => (
                          <option key={level} value={level}>{level === 6 ? 'VVIP' : `VIP${level}`}</option>
                        ))}
                      </select>
                    </td>
                    <td><code>{member.referralCode}</code></td>
                    <td><strong>{formatPoints(member.points)}</strong></td>
                    <td>
                      <select
                        className={`ad-inline-select status-${member.accountStatus || 'active'}`}
                        value={member.accountStatus || 'active'}
                        aria-label={`設定 ${member.displayName} 的帳號狀態`}
                        onChange={(event) => setMemberStatus(member, event.target.value)}
                      >
                        <option value="active">正常</option>
                        <option value="suspended">停權</option>
                        <option value="closed">關閉帳號</option>
                      </select>
                      {member.chatMuted && <small className="ad-cell-note">聊天禁言至 {formatDateTime(member.chatMutedUntil)}</small>}
                    </td>
                    <td>{formatDate(member.createdAt)}</td>
                    <td>
                      <div className="ad-row-actions">
                        <button className="ad-row-button" type="button" onClick={() => { setBonusTarget(member); setBonusForm({ points: '', description: '' }) }}>
                          <Sparkles size={13} /> 派彩金
                        </button>
                        <button className="ad-row-button" type="button" onClick={() => openDetail(member.id)}><Coins size={13} /> 點數與帳本</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="ad-pagination">
          <span>第 {page} / {totalPages} 頁</span>
          <div>
            <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>上一頁</button>
            <button type="button" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>下一頁</button>
          </div>
        </div>
      </section>

      {detail && (
        <Dialog title={detail.member?.displayName || '會員資料'} eyebrow={`MEMBER #${detail.id}`} onClose={() => setDetail(null)} wide>
          {detailLoading || !detail.member ? <Spinner /> : (
            <div className="ad-stack">
              <div className="ad-member-summary">
                <span className="ad-avatar">{detail.member.displayName.slice(0, 1)}</span>
                <div>
                  <strong>{detail.member.displayName}</strong>
                  <small>{detail.member.email} · 加入 {formatDateTime(detail.member.createdAt)}</small>
                </div>
                <span className="ad-balance">{formatPoints(detail.member.points)} 點</span>
              </div>
              <div className="ad-detail-facts">
                <div><span>推薦碼</span><strong>{detail.member.referralCode}</strong></div>
                <div><span>推薦人數</span><strong>{detail.member.invitedCount}</strong></div>
                <div><span>登入手機</span><strong>{detail.member.phoneMasked || '未綁定'}</strong></div>
                <div><span>VIP 等級</span><strong>{detail.member.vipLabel}</strong></div>
                <div>
                  <span>綁定獎勵</span>
                  <strong>{detail.member.phoneBindRewarded ? `已發放 ${formatDate(detail.member.phoneBindRewardedAt)}` : '未發放'}</strong>
                </div>
                <div><span>帳號狀態</span><strong>{statusLabels[detail.member.accountStatus || 'active'] || '正常'}</strong></div>
                <div>
                  <span>聊天禁言</span>
                  <strong>{detail.member.chatMuted ? `禁言至 ${formatDateTime(detail.member.chatMutedUntil)}` : '正常'}</strong>
                </div>
                <div className="ad-detail-status">
                  <span>設定帳號狀態</span>
                  <select
                    value={detail.member.accountStatus || 'active'}
                    onChange={(event) => setMemberStatus(detail.member, event.target.value)}
                  >
                    <option value="active">正常</option>
                    <option value="suspended">停權</option>
                    <option value="closed">關閉帳號</option>
                  </select>
                </div>
              </div>

              <form className="ad-adjust-form" onSubmit={submitPhone}>
                <Field label="簡訊登入用手機" hint="綁定後該會員即可用簡訊驗證碼登入；送出空白可解除綁定。">
                  <input
                    inputMode="numeric"
                    value={phoneDraft}
                    onChange={(event) => setPhoneDraft(event.target.value.replace(/[^\d\s+-]/g, ''))}
                    placeholder={detail.member.phoneMasked || '0912345678'}
                  />
                </Field>
                <button className="ktj-button ktj-button-navy" type="submit" disabled={busy}>儲存手機</button>
              </form>

              <form className="ad-adjust-form" onSubmit={submitVip}>
                <Field label="VIP 等級" hint="1～5 為 VIP1～VIP5，6 為 VVIP；綁定手機自動升級由「系統設定」控制。">
                  <select value={vipLevel} onChange={(event) => setVipLevel(Number(event.target.value))}>
                    {[1, 2, 3, 4, 5, 6].map((level) => (
                      <option key={level} value={level}>{level === 6 ? 'VVIP' : `VIP${level}`}</option>
                    ))}
                  </select>
                </Field>
                <button className="ktj-button ktj-button-navy" type="submit" disabled={busy}>更新 VIP</button>
                {detail.member.phoneBindRewarded && (
                  <button className="ktj-button ktj-button-outline" type="button" onClick={resetPhoneBonus} disabled={busy}>重設綁定獎勵</button>
                )}
              </form>

              <form className="ad-adjust-form" onSubmit={submitAdjustment}>
                <Field label="異動點數" hint="正數加點、負數扣點，需填寫原因。">
                  <input required type="number" step="1" value={adjustment.amount} onChange={(event) => setAdjustment({ ...adjustment, amount: event.target.value })} placeholder="+1000 / -500" />
                </Field>
                <Field label="異動原因">
                  <input required minLength="3" maxLength="120" value={adjustment.description} onChange={(event) => setAdjustment({ ...adjustment, description: event.target.value })} placeholder="例：活動補點" />
                </Field>
                <button className="ktj-button ktj-button-gold" type="submit" disabled={busy}>確認異動</button>
              </form>

              <div>
                <h3 className="ad-subheading">點數帳本（最近 50 筆）</h3>
                {detail.ledger.length === 0 ? <p className="ad-muted">尚無點數異動。</p> : (
                  <ul className="ad-ledger">
                    {detail.ledger.map((entry) => (
                      <li key={entry.id}>
                        <span className="ad-ledger-copy">
                          <strong>{entry.description}</strong>
                          <small>{formatDateTime(entry.createdAt)} · {entry.type}</small>
                        </span>
                        <span className={entry.amount < 0 ? 'ad-amount negative' : 'ad-amount'}>
                          {entry.amount > 0 ? '+' : ''}{formatPoints(entry.amount)}
                        </span>
                        <span className="ad-ledger-balance">餘額 {formatPoints(entry.balanceAfter)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </Dialog>
      )}

      {bonusTarget && (
        <Dialog title={`派彩金給 ${bonusTarget.displayName}`} eyebrow={`MEMBER #${bonusTarget.id}`} onClose={() => setBonusTarget(null)}>
          <form className="ad-stack" onSubmit={submitBonus}>
            <Field label="彩金點數" hint="以「彩金」名義入帳（帳本類型 admin_bonus），上限 10,000,000 點。">
              <input
                required
                type="number"
                min="1"
                max="10000000"
                step="1"
                value={bonusForm.points}
                onChange={(event) => setBonusForm({ ...bonusForm, points: event.target.value })}
                placeholder="例：1000"
              />
            </Field>
            <Field label="彩金原因" hint="2 至 120 字元，會寫入點數帳本與操作紀錄。">
              <input
                required
                minLength="2"
                maxLength="120"
                value={bonusForm.description}
                onChange={(event) => setBonusForm({ ...bonusForm, description: event.target.value })}
                placeholder="例：活動彩金"
              />
            </Field>
            <div className="ad-form-actions">
              <button className="ktj-button ktj-button-outline" type="button" onClick={() => setBonusTarget(null)}>取消</button>
              <button className="ktj-button ktj-button-gold" type="submit" disabled={busy}>派發彩金</button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  )
}

function BannersPanel({ data, reload, notify }) {
  const banners = data?.banners || []
  const [form, setForm] = useState({ title: '', subtitle: '' })
  const [busy, setBusy] = useState(false)

  async function createBanner(event) {
    event.preventDefault()
    setBusy(true)
    try {
      await api('/api/admin/banners', { method: 'POST', body: JSON.stringify(form) })
      notify('活動公告已建立')
      setForm({ title: '', subtitle: '' })
      reload()
    } catch (error) {
      notify(error.message)
    } finally {
      setBusy(false)
    }
  }

  async function toggleBanner(banner) {
    try {
      await api(`/api/admin/banners/${banner.id}`, { method: 'PATCH', body: JSON.stringify({ enabled: !banner.enabled }) })
      reload()
    } catch (error) {
      notify(error.message)
    }
  }

  async function deleteBanner(banner) {
    if (!window.confirm(`確定要刪除「${banner.title}」嗎？`)) return
    try {
      await api(`/api/admin/banners/${banner.id}`, { method: 'DELETE' })
      notify('活動公告已刪除')
      reload()
    } catch (error) {
      notify(error.message)
    }
  }

  return (
    <div className="ad-stack">
      <section className="ad-card">
        <div className="ad-card-head"><div><h3>新增活動公告</h3><p>顯示於前台大廳與官方網站的公告列。</p></div></div>
        <form className="ad-form-grid" onSubmit={createBanner}>
          <Field label="活動標題">
            <input required minLength="2" maxLength="100" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="公告標題" />
          </Field>
          <Field label="副標題">
            <input maxLength="180" value={form.subtitle} onChange={(event) => setForm({ ...form, subtitle: event.target.value })} placeholder="補充說明（選填）" />
          </Field>
          <div className="ad-form-actions">
            <button className="ktj-button ktj-button-navy" type="submit" disabled={busy}>建立公告</button>
          </div>
        </form>
      </section>

      <section className="ad-card ad-table-card">
        {banners.length === 0 ? (
          <EmptyState icon={<Ticket size={28} />} title="尚未建立公告" description="使用上方表單新增第一則活動公告。" />
        ) : (
          <div className="ad-table-wrap">
            <table className="ad-table">
              <thead><tr><th>標題</th><th>副標題</th><th>狀態</th><th>建立時間</th><th className="ad-col-actions">管理</th></tr></thead>
              <tbody>
                {banners.map((banner) => (
                  <tr key={banner.id}>
                    <td><strong>{banner.title}</strong></td>
                    <td>{banner.subtitle || '—'}</td>
                    <td><span className={`ktj-pill ${banner.enabled ? 'ktj-pill-live' : 'ktj-pill-off'}`}>{banner.enabled ? '顯示中' : '已隱藏'}</span></td>
                    <td>{formatDate(banner.createdAt)}</td>
                    <td>
                      <div className="ad-row-actions">
                        <button className="ad-row-button" type="button" onClick={() => toggleBanner(banner)}><Power size={13} /> {banner.enabled ? '隱藏' : '顯示'}</button>
                        <button className="ad-row-button is-danger" type="button" aria-label={`刪除 ${banner.title}`} onClick={() => deleteBanner(banner)}><Trash2 size={13} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

function ReferralsPanel({ data }) {
  const referrals = data?.referrals || []
  return (
    <section className="ad-card ad-table-card">
      <div className="ad-card-head">
        <div><h3>會員推薦紀錄</h3><p>共 {referrals.length} 筆；目前只追蹤關係，獎勵規則待平台公告。</p></div>
      </div>
      {referrals.length === 0 ? (
        <EmptyState icon={<Gift size={28} />} title="目前沒有推薦紀錄" description="會員使用推薦碼註冊後會顯示於此。" />
      ) : (
        <div className="ad-table-wrap">
          <table className="ad-table">
            <thead><tr><th>推薦人</th><th>新會員</th><th>推薦碼</th><th>建立時間</th><th>獎勵狀態</th></tr></thead>
            <tbody>
              {referrals.map((referral) => (
                <tr key={referral.id}>
                  <td><strong>{referral.referrerName}</strong><small className="ad-cell-note">{referral.referrerEmail}</small></td>
                  <td><strong>{referral.invitedName}</strong><small className="ad-cell-note">{referral.invitedEmail}</small></td>
                  <td><code>{referral.referralCode}</code></td>
                  <td>{formatDateTime(referral.createdAt)}</td>
                  <td><span className="ktj-pill ktj-pill-warn">規則待設定</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

const gashStatusLabels = {
  PENDING: '待確認',
  SUCCESS: '已入帳',
  FAILED: '交易失敗',
  REJECTED: '參數不符',
  CHARGEBACK: '已調退',
}

const gashStatusTone = {
  SUCCESS: 'ktj-pill-live',
  PENDING: 'ktj-pill-warn',
  FAILED: 'ktj-pill-danger',
  REJECTED: 'ktj-pill-danger',
  CHARGEBACK: 'ktj-pill-danger',
}

// GASH 儲值訂單：可手動查單（checkorder.asmx）、補請款（settle.asmx）與立即觸發批次對帳。
function GashPanel({ data, reload, notify }) {
  const orders = data?.orders || []
  const [busyKey, setBusyKey] = useState('')
  const [detail, setDetail] = useState(null)

  async function runAction(orderId, kind) {
    setBusyKey(`${orderId}:${kind}`)
    try {
      await api(`/api/admin/gash/orders/${encodeURIComponent(orderId)}/${kind}`, { method: 'POST' })
      notify(kind === 'query' ? `已查單：${orderId}` : `已送出請款：${orderId}`)
      reload()
    } catch (error) {
      notify(error.message)
    } finally {
      setBusyKey('')
    }
  }

  async function reconcile() {
    setBusyKey('reconcile')
    try {
      const result = await api('/api/admin/gash/reconcile', { method: 'POST' })
      notify(`批次對帳完成：查單 ${result.queried ?? 0} 筆、請款 ${result.settled ?? 0} 筆`)
      reload()
    } catch (error) {
      notify(error.message)
    } finally {
      setBusyKey('')
    }
  }

  async function openDetail(orderId) {
    try {
      setDetail(await api(`/api/admin/gash/orders/${encodeURIComponent(orderId)}`))
    } catch (error) {
      notify(error.message)
    }
  }

  return (
    <section className="ad-card ad-table-card">
      <div className="ad-card-head">
        <div>
          <h3>GASH 儲值訂單</h3>
          <p>
            {data?.configured
              ? `${data.environment === 'production' ? '正式環境' : '測試環境'} · 1 TWD = ${data.pointsPerTwd} 點 · `
              : '尚未填入交易密碼／金鑰 · '}
            共 {orders.length} 筆
          </p>
        </div>
        <button
          className="ad-row-button"
          type="button"
          onClick={reconcile}
          disabled={!data?.configured || busyKey === 'reconcile'}
        >
          {busyKey === 'reconcile' ? '對帳中…' : '立即對帳'}
        </button>
      </div>
      {orders.length === 0 ? (
        <EmptyState
          icon={<CreditCard size={28} />}
          title="目前沒有儲值訂單"
          description="會員於前台建立 GASH 儲值訂單後會顯示於此。"
        />
      ) : (
        <div className="ad-table-wrap">
          <table className="ad-table">
            <thead>
              <tr>
                <th>時間</th><th>會員</th><th>訂單編號</th><th>金額</th><th>點數</th>
                <th>狀態</th><th>付款通路</th><th>GPS 交易編號</th><th>請款</th><th className="ad-col-actions">操作</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => (
                <tr key={order.orderId}>
                  <td>{formatDateTime(order.createdAt)}</td>
                  <td>
                    <strong>{order.userName}</strong>
                    <small className="ad-cell-note">{order.userEmail}</small>
                  </td>
                  <td><code>{order.orderId}</code></td>
                  <td>{formatPoints(order.amount)} {order.currency}</td>
                  <td>{formatPoints(order.points)}</td>
                  <td>
                    <span className={`ktj-pill ${gashStatusTone[order.status] || 'ktj-pill-warn'}`}>
                      {gashStatusLabels[order.status] || order.status}
                    </span>
                    {order.rcode ? <small className="ad-cell-note">RCODE {order.rcode}</small> : null}
                  </td>
                  <td>
                    {order.paidName || '—'}
                    {order.paid ? <small className="ad-cell-note">{order.paid}</small> : null}
                  </td>
                  <td>{order.rrn || '—'}</td>
                  <td>{order.settled ? '已請款' : order.settleRcode ? `未完成（${order.settleRcode}）` : '—'}</td>
                  <td className="ad-col-actions">
                    <button className="ad-row-button" type="button" onClick={() => openDetail(order.orderId)}>
                      明細
                    </button>
                    <button
                      className="ad-row-button"
                      type="button"
                      onClick={() => runAction(order.orderId, 'query')}
                      disabled={!data?.configured || busyKey === `${order.orderId}:query`}
                    >
                      查單
                    </button>
                    <button
                      className="ad-row-button"
                      type="button"
                      onClick={() => runAction(order.orderId, 'settle')}
                      disabled={!data?.configured || order.status !== 'SUCCESS' || busyKey === `${order.orderId}:settle`}
                    >
                      請款
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {detail && (
        <Dialog title={`GASH 訂單 ${detail.order.orderId}`} eyebrow="GASH ORDER" onClose={() => setDetail(null)} wide>
          <p className="ad-muted">
            {detail.order.userName}（{detail.order.userEmail}）· {formatPoints(detail.order.amount)} {detail.order.currency}
            {' · '}{formatPoints(detail.order.points)} 點 · ERPC {detail.order.erpcVerified ? '驗證通過' : '未驗證'}
          </p>
          <p className="ad-muted">
            付款通路：{detail.order.paidName || '—'}{detail.order.paid ? `（${detail.order.paid}）` : ''}
            {' · '}GPS 交易編號：{detail.order.rrn || '—'}
            {' · '}請款：{detail.order.settled ? '已完成' : detail.order.settleRcode ? `未完成（${detail.order.settleRcode}）` : '—'}
          </p>
          <h4 className="ad-json-title">事件紀錄</h4>
          <ul className="ad-timeline">
            {detail.events.map((event) => (
              <li key={event.id}>
                <strong>{event.source}</strong>
                <small>{formatDateTime(event.createdAt)} · {event.status || '—'} {event.rcode ? `/ ${event.rcode}` : ''}</small>
                <span>{event.detail}</span>
              </li>
            ))}
          </ul>
          <h4 className="ad-json-title">最後一次電文</h4>
          <pre className="ad-json">{detail.order.lastPayload || detail.order.requestPayload || '（尚無電文）'}</pre>
        </Dialog>
      )}
    </section>
  )
}

function CallbacksPanel({ data, notify }) {
  const callbacks = data?.callbacks || []
  const [detail, setDetail] = useState(null)

  async function openDetail(id) {
    try {
      const { callback } = await api(`/api/admin/payment-callbacks/${id}`)
      setDetail(callback)
    } catch (error) {
      notify(error.message)
    }
  }

  return (
    <section className="ad-card ad-table-card">
      <div className="ad-card-head">
        <div><h3>金流回調紀錄</h3><p>共 {callbacks.length} 筆；外站傳入的內容會原樣保存，供後續補驗簽與對帳。</p></div>
      </div>
      {callbacks.length === 0 ? (
        <EmptyState icon={<Webhook size={28} />} title="目前沒有回調紀錄" description="金流或遊戲供應商呼叫 /api/payment/callback 後會顯示於此。" />
      ) : (
        <div className="ad-table-wrap">
          <table className="ad-table">
            <thead><tr><th>時間</th><th>方法</th><th>來源 IP</th><th>Content-Type</th><th className="ad-col-actions">內容</th></tr></thead>
            <tbody>
              {callbacks.map((callback) => (
                <tr key={callback.id}>
                  <td>{formatDateTime(callback.createdAt)}</td>
                  <td><code>{callback.method}</code></td>
                  <td>{callback.ip || '—'}</td>
                  <td>{callback.contentType || '—'}</td>
                  <td><button className="ad-row-button" type="button" onClick={() => openDetail(callback.id)}>查看內容</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {detail && (
        <Dialog title={`回調 #${detail.id}`} eyebrow="PAYMENT CALLBACK" onClose={() => setDetail(null)} wide>
          <p className="ad-muted">{detail.method} · {detail.ip} · {formatDateTime(detail.createdAt)}</p>
          <pre className="ad-json">{JSON.stringify({ query: detail.queryData, body: detail.bodyData }, null, 2)}</pre>
        </Dialog>
      )}
    </section>
  )
}

function LogsPanel({ data }) {
  const logs = data?.logs || []
  return (
    <section className="ad-card ad-table-card">
      <div className="ad-card-head">
        <div><h3>操作紀錄</h3><p>最近 {logs.length} 筆管理操作，含操作者與目標。</p></div>
      </div>
      {logs.length === 0 ? (
        <EmptyState icon={<ScrollText size={28} />} title="尚無操作紀錄" description="新增遊戲、異動點數或修改設定後會自動記錄。" />
      ) : (
        <div className="ad-table-wrap">
          <table className="ad-table">
            <thead><tr><th>時間</th><th>操作者</th><th>動作</th><th>目標</th><th>說明</th></tr></thead>
            <tbody>
              {logs.map((log) => (
                <tr key={log.id}>
                  <td>{formatDateTime(log.createdAt)}</td>
                  <td>{log.actorEmail}</td>
                  <td><code>{log.action}</code></td>
                  <td>{log.targetType}{log.targetId ? ` #${log.targetId}` : ''}</td>
                  <td>{log.detail || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

const vipThresholdLevels = [3, 4, 5, 6]
const defaultVipDeposit = { 3: 1000, 4: 5000, 5: 10000, 6: 20000 }
const defaultVipBet = { 3: 5000000, 4: 20000000, 5: 50000000, 6: 80000000 }

function parseThresholdMap(raw, field, fallback) {
  if (!raw) return { ...fallback }
  try {
    const list = JSON.parse(raw)
    if (!Array.isArray(list)) return { ...fallback }
    const map = { ...fallback }
    for (const item of list) {
      const level = Number(item?.level)
      if (vipThresholdLevels.includes(level)) map[level] = Number(item?.[field]) || 0
    }
    return map
  } catch {
    return { ...fallback }
  }
}

function SettingsPanel({ data, reload, notify }) {
  const settings = data?.settings || {}
  const staff = data?.staff || []
  const [announcement, setAnnouncement] = useState(settings.announcement || '')
  const [maintenance, setMaintenance] = useState(settings.maintenanceMode === '1')
  // 手機綁定獎勵：綁定後自動派點與升 VIP，前台會員中心會顯示這裡的設定。
  const [phoneBind, setPhoneBind] = useState({ enabled: true, points: 10000, vipLevel: 2 })
  // 點數匯率：遊戲換算（pointsPerCurrency）與 GASH 儲值換算（pointsPerTwd）。
  const [rates, setRates] = useState({ pointsPerCurrency: 130, pointsPerTwd: 100 })
  // VIP 自動升級制度：開關、首儲保底等級，以及 VIP3～VVIP 的累積儲值／累積押注門檻。
  const [vipRules, setVipRules] = useState({
    enabled: true,
    firstDepositLevel: 3,
    deposit: defaultVipDeposit,
    bet: defaultVipBet,
  })
  const [chatEnabled, setChatEnabled] = useState(true)
  const [busy, setBusy] = useState(false)
  const [staffForm, setStaffForm] = useState({ displayName: '', email: '', password: '' })

  useEffect(() => {
    setAnnouncement(settings.announcement || '')
    setMaintenance(settings.maintenanceMode === '1')
    setPhoneBind({
      enabled: settings.phoneBindBonusEnabled !== '0',
      points: Number(settings.phoneBindBonusPoints ?? 10000),
      vipLevel: Number(settings.phoneBindVipLevel ?? 2),
    })
    setRates({
      pointsPerCurrency: Number(settings.pointsPerCurrency ?? 130),
      pointsPerTwd: Number(settings.pointsPerTwd ?? 100),
    })
    setVipRules({
      enabled: settings.vipAutoUpgradeEnabled !== '0',
      firstDepositLevel: Number(settings.vipFirstDepositLevel ?? 3),
      deposit: parseThresholdMap(settings.vipDepositThresholds, 'amount', defaultVipDeposit),
      bet: parseThresholdMap(settings.vipBetThresholds, 'points', defaultVipBet),
    })
    setChatEnabled(settings.chatEnabled !== '0')
  }, [
    settings.announcement,
    settings.maintenanceMode,
    settings.phoneBindBonusEnabled,
    settings.phoneBindBonusPoints,
    settings.phoneBindVipLevel,
    settings.pointsPerCurrency,
    settings.pointsPerTwd,
    settings.vipAutoUpgradeEnabled,
    settings.vipFirstDepositLevel,
    settings.vipDepositThresholds,
    settings.vipBetThresholds,
    settings.chatEnabled,
  ])

  async function saveSettings(event) {
    event.preventDefault()
    setBusy(true)
    try {
      await api('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({ announcement, maintenanceMode: maintenance }),
      })
      notify('系統設定已更新')
      reload()
    } catch (error) {
      notify(error.message)
    } finally {
      setBusy(false)
    }
  }

  // 手機綁定獎勵存檔：後台設定後，前台綁定成功即自動派點並升級 VIP。
  async function savePhoneBind(event) {
    event.preventDefault()
    setBusy(true)
    try {
      await api('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          phoneBindBonusEnabled: phoneBind.enabled,
          phoneBindBonusPoints: Number(phoneBind.points) || 0,
          phoneBindVipLevel: Number(phoneBind.vipLevel) || 0,
        }),
      })
      notify('手機綁定獎勵設定已更新，前台立即生效')
      reload()
    } catch (error) {
      notify(error.message)
    } finally {
      setBusy(false)
    }
  }

  // 點數匯率存檔：前台進遊戲、GASH 儲值頁的換算數字都直接讀這裡的設定。
  async function saveRates(event) {
    event.preventDefault()
    setBusy(true)
    try {
      await api('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          pointsPerCurrency: Number(rates.pointsPerCurrency),
          pointsPerTwd: Number(rates.pointsPerTwd),
        }),
      })
      notify('點數匯率已更新，前台立即生效')
      reload()
    } catch (error) {
      notify(error.message)
    } finally {
      setBusy(false)
    }
  }

  // VIP 自動升級存檔：門檻取自 VIP 條件表，會員儲值或下注達標即自動升級（只升不降）。
  async function saveVipRules(event) {
    event.preventDefault()
    setBusy(true)
    try {
      await api('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          vipAutoUpgradeEnabled: vipRules.enabled,
          vipFirstDepositLevel: Number(vipRules.firstDepositLevel) || 0,
          vipDepositThresholds: vipThresholdLevels.map((level) => ({ level, amount: Number(vipRules.deposit[level]) || 0 })),
          vipBetThresholds: vipThresholdLevels.map((level) => ({ level, points: Number(vipRules.bet[level]) || 0 })),
        }),
      })
      notify('VIP 制度已更新，下一次儲值或下注即套用')
      reload()
    } catch (error) {
      notify(error.message)
    } finally {
      setBusy(false)
    }
  }

  async function saveChatEnabled() {
    setBusy(true)
    try {
      await api('/api/admin/settings', { method: 'PATCH', body: JSON.stringify({ chatEnabled }) })
      notify(chatEnabled ? '聊天頻道已開放' : '聊天頻道已關閉')
      reload()
    } catch (error) {
      notify(error.message)
    } finally {
      setBusy(false)
    }
  }

  async function createStaff(event) {
    event.preventDefault()
    setBusy(true)
    try {
      await api('/api/admin/staff', { method: 'POST', body: JSON.stringify(staffForm) })
      notify('工作人員帳號已建立')
      setStaffForm({ displayName: '', email: '', password: '' })
      reload()
    } catch (error) {
      notify(error.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="ad-grid-2">
      <section className="ad-card">
        <div className="ad-card-head"><div><h3>平台設定</h3><p>前台公告與維護模式。</p></div></div>
        <form className="ad-stack" onSubmit={saveSettings}>
          <Field label="前台公告" hint="顯示於遊戲大廳與官網活動列；2 至 200 字。">
            <textarea required minLength="2" maxLength="200" value={announcement} onChange={(event) => setAnnouncement(event.target.value)} />
          </Field>
          <label className="ad-checkbox">
            <input type="checkbox" checked={maintenance} onChange={(event) => setMaintenance(event.target.checked)} />
            <span><strong>維護模式</strong><small>開啟後前台暫停啟動遊戲，並顯示維護提示。</small></span>
          </label>
          <button className="ktj-button ktj-button-navy" type="submit" disabled={busy}>儲存設定</button>
        </form>
      </section>

      <section className="ad-card">
        <div className="ad-card-head"><div><h3>手機綁定獎勵</h3><p>綁定手機後自動派點與升級 VIP，前台會員中心同步顯示。</p></div></div>
        <form className="ad-stack" onSubmit={savePhoneBind}>
          <label className="ad-checkbox">
            <input
              type="checkbox"
              checked={phoneBind.enabled}
              onChange={(event) => setPhoneBind({ ...phoneBind, enabled: event.target.checked })}
            />
            <span><strong>綁定自動派點</strong><small>每個帳號僅自動發放一次；重設後可再發。</small></span>
          </label>
          <div className="ad-form-grid">
            <Field label="綁定贈點" hint="0 表示不派點，上限 1,000,000。">
              <input
                type="number"
                min="0"
                max="1000000"
                step="1"
                value={phoneBind.points}
                disabled={!phoneBind.enabled}
                onChange={(event) => setPhoneBind({ ...phoneBind, points: event.target.value })}
              />
            </Field>
            <Field label="綁定後 VIP 等級" hint="0 表示維持原等級；6 為 VVIP。">
              <select value={phoneBind.vipLevel} onChange={(event) => setPhoneBind({ ...phoneBind, vipLevel: Number(event.target.value) })}>
                <option value={0}>不升級</option>
                {[1, 2, 3, 4, 5, 6].map((level) => (
                  <option key={level} value={level}>{level === 6 ? 'VVIP' : `VIP${level}`}</option>
                ))}
              </select>
            </Field>
          </div>
          <p className="ad-muted">目前設定：{phoneBind.enabled && Number(phoneBind.points) > 0 ? `綁定送 ${formatPoints(phoneBind.points)} 點` : '不派點'}{
            Number(phoneBind.vipLevel) > 0 ? `，並升 ${phoneBind.vipLevel >= 6 ? 'VVIP' : `VIP${phoneBind.vipLevel}`}` : '，不升等'
          }。</p>
          <button className="ktj-button ktj-button-gold" type="submit" disabled={busy}>儲存綁定獎勵</button>
        </form>
      </section>

      <section className="ad-card">
        <div className="ad-card-head"><div><h3>點數匯率</h3><p>站內點數與遊戲幣別、新台幣的換算，改完前台立即生效。</p></div></div>
        <form className="ad-stack" onSubmit={saveRates}>
          <div className="ad-form-grid">
            <Field label="遊戲換算（1 NTD = ? 點）" hint="進遊戲、轉入遊戲錢包時使用；與廠商帳務結算相關。">
              <input
                type="number"
                min="1"
                max="100000"
                step="1"
                required
                value={rates.pointsPerCurrency}
                onChange={(event) => setRates({ ...rates, pointsPerCurrency: event.target.value })}
              />
            </Field>
            <Field label="儲值換算（1 TWD = ? 點）" hint="GASH 儲值頁與建立訂單時使用；影響玩家儲值拿到的點數。">
              <input
                type="number"
                min="1"
                max="100000"
                step="1"
                required
                value={rates.pointsPerTwd}
                onChange={(event) => setRates({ ...rates, pointsPerTwd: event.target.value })}
              />
            </Field>
          </div>
          <p className="ad-muted">
            目前設定：1 NTD = {formatPoints(rates.pointsPerCurrency)} 點、1 TWD = {formatPoints(rates.pointsPerTwd)} 點。
            兩者建議設成相同數字，否則「儲值拿到的點數」與「進遊戲換回的錢」比例不一致。
          </p>
          <p className="ad-muted">
            範例：儲值 1,000 元可得 {formatPoints(Math.floor(1000 * (Number(rates.pointsPerTwd) || 0)))} 點；
            該點數進遊戲約值 {Math.floor(1000 * (Number(rates.pointsPerTwd) || 0) / (Number(rates.pointsPerCurrency) || 1))} NTD。
            已成立的訂單與既有點數不會回溯。
          </p>
          <button className="ktj-button ktj-button-gold" type="submit" disabled={busy}>儲存匯率</button>
        </form>
      </section>

      <section className="ad-card">
        <div className="ad-card-head">
          <div><h3>VIP 制度（自動升級）</h3><p>會員當月累積儲值或累積押注達門檻即自動升級，只升不降。</p></div>
        </div>
        <form className="ad-stack" onSubmit={saveVipRules}>
          <label className="ad-checkbox">
            <input type="checkbox" checked={vipRules.enabled} onChange={(event) => setVipRules({ ...vipRules, enabled: event.target.checked })} />
            <span><strong>啟用自動升級</strong><small>關閉後只有手機綁定與後台手動調整會改變 VIP 等級。</small></span>
          </label>
          <Field label="首儲保底 VIP 等級" hint="首次成功儲值後至少升到此等級；0 表示不升級。">
            <select value={vipRules.firstDepositLevel} onChange={(event) => setVipRules({ ...vipRules, firstDepositLevel: Number(event.target.value) })}>
              <option value={0}>不升級</option>
              {[1, 2, 3, 4, 5, 6].map((level) => (
                <option key={level} value={level}>{level === 6 ? 'VVIP' : `VIP${level}`}</option>
              ))}
            </select>
          </Field>
          <div className="ad-vip-table">
            <div className="ad-vip-row ad-vip-row-head"><span>等級</span><span>累積儲值（TWD／月）</span><span>累積押注（點／月）</span></div>
            {vipThresholdLevels.map((level) => (
              <div className="ad-vip-row" key={level}>
                <strong>{level === 6 ? 'VVIP' : `VIP${level}`}</strong>
                <input
                  type="number"
                  min="0"
                  step="1"
                  aria-label={`${level === 6 ? 'VVIP' : `VIP${level}`} 累積儲值門檻`}
                  value={vipRules.deposit[level]}
                  onChange={(event) => setVipRules({ ...vipRules, deposit: { ...vipRules.deposit, [level]: event.target.value } })}
                />
                <input
                  type="number"
                  min="0"
                  step="1"
                  aria-label={`${level === 6 ? 'VVIP' : `VIP${level}`} 累積押注門檻`}
                  value={vipRules.bet[level]}
                  onChange={(event) => setVipRules({ ...vipRules, bet: { ...vipRules.bet, [level]: event.target.value } })}
                />
              </div>
            ))}
          </div>
          <p className="ad-muted">門檻取自 VIP 條件表；累積儲值以當月 GASH 已入帳訂單計算、累積押注以當月遊戲下注扣點計算，每月重新起算。填 0 表示該條件不啟用。</p>
          <button className="ktj-button ktj-button-gold" type="submit" disabled={busy}>儲存 VIP 制度</button>
        </form>
      </section>

      <section className="ad-card">
        <div className="ad-card-head"><div><h3>聊天頻道</h3><p>前台公共聊天室的開關；訊息刪除、禁言與自動廣播在「聊天管理」。</p></div></div>
        <label className="ad-checkbox">
          <input type="checkbox" checked={chatEnabled} onChange={(event) => setChatEnabled(event.target.checked)} />
          <span><strong>開放聊天頻道</strong><small>關閉後前台隱藏入口，API 也會拒絕發言。</small></span>
        </label>
        <div className="ad-form-actions">
          <button className="ktj-button ktj-button-navy" type="button" onClick={saveChatEnabled} disabled={busy}>儲存聊天設定</button>
        </div>
      </section>

      <section className="ad-card">
        <div className="ad-card-head"><div><h3>工作人員帳號</h3><p>共 {staff.length} 位管理員。</p></div></div>
        <ul className="ad-staff-list">
          {staff.map((member) => (
            <li key={member.id}>
              <span className="ad-avatar small">{member.displayName.slice(0, 1)}</span>
              <span><strong>{member.displayName}</strong><small>{member.email}</small></span>
              <span className="ktj-pill ktj-pill-live">管理員</span>
            </li>
          ))}
        </ul>
        <form className="ad-stack ad-staff-form" onSubmit={createStaff}>
          <h3 className="ad-subheading"><UserPlus size={15} /> 新增工作人員</h3>
          <div className="ad-form-grid">
            <Field label="暱稱">
              <input required minLength="2" maxLength="40" value={staffForm.displayName} onChange={(event) => setStaffForm({ ...staffForm, displayName: event.target.value })} />
            </Field>
            <Field label="電子郵件">
              <input required type="email" value={staffForm.email} onChange={(event) => setStaffForm({ ...staffForm, email: event.target.value })} />
            </Field>
            <Field label="初始密碼" hint="至少 12 個字元，建立後請要求本人變更。">
              <input required type="password" minLength="12" value={staffForm.password} onChange={(event) => setStaffForm({ ...staffForm, password: event.target.value })} />
            </Field>
          </div>
          <button className="ktj-button ktj-button-outline" type="submit" disabled={busy}>建立工作人員</button>
        </form>
      </section>
    </div>
  )
}

const bonusKindLabels = { first: '首次儲值', each: '每筆儲值' }
const emptyBonusRule = {
  name: '',
  kind: 'first',
  minAmount: 150,
  rewardType: 'percent',
  rewardValue: 10,
  maxRewardPoints: 0,
}

// 儲值彩金規則：會員 GASH 儲值成功入帳時，依規則自動發放彩金點數（帳本 entry_type = deposit_bonus）。
function DepositBonusPanel({ data, reload, notify }) {
  const rules = data?.rules || []
  const claims = data?.claims || []
  const [form, setForm] = useState(emptyBonusRule)
  const [editing, setEditing] = useState(null)
  const [busy, setBusy] = useState(false)

  async function createRule(event) {
    event.preventDefault()
    setBusy(true)
    try {
      await api('/api/admin/deposit-bonus', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          minAmount: Number(form.minAmount),
          rewardValue: Number(form.rewardValue),
          maxRewardPoints: Number(form.maxRewardPoints) || 0,
        }),
      })
      notify('儲值彩金規則已建立，儲值入帳時自動發放')
      setForm(emptyBonusRule)
      reload()
    } catch (error) {
      notify(error.message)
    } finally {
      setBusy(false)
    }
  }

  async function toggleRule(rule) {
    try {
      await api(`/api/admin/deposit-bonus/${rule.id}`, { method: 'PATCH', body: JSON.stringify({ enabled: !rule.enabled }) })
      notify(rule.enabled ? '彩金規則已停用' : '彩金規則已啟用')
      reload()
    } catch (error) {
      notify(error.message)
    }
  }

  async function deleteRule(rule) {
    if (!window.confirm(`確定要刪除「${rule.name}」嗎？已發放的彩金紀錄會保留。`)) return
    try {
      await api(`/api/admin/deposit-bonus/${rule.id}`, { method: 'DELETE' })
      notify('彩金規則已刪除')
      reload()
    } catch (error) {
      notify(error.message)
    }
  }

  async function saveRule(event) {
    event.preventDefault()
    setBusy(true)
    try {
      await api(`/api/admin/deposit-bonus/${editing.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editing.name,
          kind: editing.kind,
          minAmount: Number(editing.minAmount),
          rewardType: editing.rewardType,
          rewardValue: Number(editing.rewardValue),
          maxRewardPoints: Number(editing.maxRewardPoints) || 0,
        }),
      })
      notify('彩金規則已更新')
      setEditing(null)
      reload()
    } catch (error) {
      notify(error.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="ad-stack">
      <section className="ad-card">
        <div className="ad-card-head">
          <div><h3>新增儲值彩金規則</h3><p>會員儲值成功入帳時自動計算彩金並寫入點數帳本（例如首次儲值 150 元送 10%）。</p></div>
        </div>
        <form className="ad-form-grid" onSubmit={createRule}>
          <Field label="規則名稱">
            <input required minLength="2" maxLength="60" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="例：首次儲值回饋 10%" />
          </Field>
          <Field label="條件">
            <select value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value })}>
              <option value="first">首次儲值（每個會員只發一次）</option>
              <option value="each">每筆儲值（符合門檻都發）</option>
            </select>
          </Field>
          <Field label="儲值門檻（TWD）" hint="單筆儲值金額需達此金額。">
            <input required type="number" min="0" step="1" value={form.minAmount} onChange={(event) => setForm({ ...form, minAmount: event.target.value })} />
          </Field>
          <Field label="彩金類型">
            <select value={form.rewardType} onChange={(event) => setForm({ ...form, rewardType: event.target.value })}>
              <option value="percent">儲值金額百分比</option>
              <option value="fixed">固定點數</option>
            </select>
          </Field>
          <Field
            label={form.rewardType === 'percent' ? '回饋百分比（%）' : '固定彩金（點）'}
            hint={form.rewardType === 'percent' ? '例：首次儲值 150 元送 10% → 彩金 15 元，依點數匯率換成 1,500 點。' : '每次符合條件固定送此點數。'}
          >
            <input required type="number" min="0.01" step="0.01" value={form.rewardValue} onChange={(event) => setForm({ ...form, rewardValue: event.target.value })} />
          </Field>
          <Field label="彩金上限（點）" hint="0 表示不設上限。">
            <input type="number" min="0" step="1" value={form.maxRewardPoints} onChange={(event) => setForm({ ...form, maxRewardPoints: event.target.value })} />
          </Field>
          <div className="ad-form-actions">
            <button className="ktj-button ktj-button-gold" type="submit" disabled={busy}>建立彩金規則</button>
          </div>
        </form>
      </section>

      <section className="ad-card ad-table-card">
        <div className="ad-card-head">
          <div><h3>彩金規則</h3><p>共 {rules.length} 條；同一筆訂單同一條規則只發一次。</p></div>
        </div>
        {rules.length === 0 ? (
          <EmptyState icon={<Sparkles size={28} />} title="尚未建立彩金規則" description="使用上方表單新增第一條，例如首次儲值滿 150 元送 10%。" />
        ) : (
          <div className="ad-table-wrap">
            <table className="ad-table">
              <thead><tr><th>規則名稱</th><th>條件</th><th>門檻</th><th>彩金</th><th>狀態</th><th className="ad-col-actions">管理</th></tr></thead>
              <tbody>
                {rules.map((rule) => (
                  <tr key={rule.id}>
                    <td><strong>{rule.name}</strong><small className="ad-cell-note">#{rule.id}</small></td>
                    <td>{bonusKindLabels[rule.kind] || rule.kind}</td>
                    <td>{formatPoints(rule.minAmount)} 元</td>
                    <td>{rule.rewardType === 'percent' ? `${rule.rewardValue}%` : `${formatPoints(rule.rewardValue)} 點`}{rule.maxRewardPoints > 0 && <small className="ad-cell-note">上限 {formatPoints(rule.maxRewardPoints)} 點</small>}</td>
                    <td><span className={`ktj-pill ${rule.enabled ? 'ktj-pill-live' : 'ktj-pill-off'}`}>{rule.enabled ? '啟用中' : '已停用'}</span></td>
                    <td>
                      <div className="ad-row-actions">
                        <button className="ad-row-button" type="button" onClick={() => setEditing({ ...rule })}><Pencil size={13} /> 編輯</button>
                        <button className={`ad-row-button ${rule.enabled ? 'is-danger' : ''}`} type="button" onClick={() => toggleRule(rule)}><Power size={13} /> {rule.enabled ? '停用' : '啟用'}</button>
                        <button className="ad-row-button is-danger" type="button" aria-label={`刪除 ${rule.name}`} onClick={() => deleteRule(rule)}><Trash2 size={13} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="ad-card ad-table-card">
        <div className="ad-card-head">
          <div><h3>最近彩金發放紀錄</h3><p>最近 {claims.length} 筆自動發放的儲值彩金。</p></div>
        </div>
        {claims.length === 0 ? (
          <EmptyState icon={<Coins size={28} />} title="尚無彩金發放紀錄" description="會員儲值達門檻並入帳後會顯示於此。" />
        ) : (
          <div className="ad-table-wrap">
            <table className="ad-table">
              <thead><tr><th>時間</th><th>會員</th><th>規則</th><th>訂單</th><th>彩金點數</th></tr></thead>
              <tbody>
                {claims.map((claim) => (
                  <tr key={claim.id}>
                    <td>{formatDateTime(claim.createdAt)}</td>
                    <td>{claim.userName || '—'}</td>
                    <td>{claim.ruleName || '—'}</td>
                    <td><code>{claim.orderId}</code></td>
                    <td><strong>+{formatPoints(claim.points)}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {editing && (
        <Dialog title="編輯彩金規則" eyebrow={`RULE #${editing.id}`} onClose={() => setEditing(null)} wide>
          <form className="ad-form-grid" onSubmit={saveRule}>
            <Field label="規則名稱">
              <input required minLength="2" maxLength="60" value={editing.name} onChange={(event) => setEditing({ ...editing, name: event.target.value })} />
            </Field>
            <Field label="條件">
              <select value={editing.kind} onChange={(event) => setEditing({ ...editing, kind: event.target.value })}>
                <option value="first">首次儲值（每個會員只發一次）</option>
                <option value="each">每筆儲值（符合門檻都發）</option>
              </select>
            </Field>
            <Field label="儲值門檻（TWD）">
              <input required type="number" min="0" step="1" value={editing.minAmount} onChange={(event) => setEditing({ ...editing, minAmount: event.target.value })} />
            </Field>
            <Field label="彩金類型">
              <select value={editing.rewardType} onChange={(event) => setEditing({ ...editing, rewardType: event.target.value })}>
                <option value="percent">儲值金額百分比</option>
                <option value="fixed">固定點數</option>
              </select>
            </Field>
            <Field label={editing.rewardType === 'percent' ? '回饋百分比（%）' : '固定彩金（點）'}>
              <input required type="number" min="0.01" step="0.01" value={editing.rewardValue} onChange={(event) => setEditing({ ...editing, rewardValue: event.target.value })} />
            </Field>
            <Field label="彩金上限（點）" hint="0 表示不設上限。">
              <input type="number" min="0" step="1" value={editing.maxRewardPoints} onChange={(event) => setEditing({ ...editing, maxRewardPoints: event.target.value })} />
            </Field>
            <div className="ad-form-actions">
              <button className="ktj-button ktj-button-outline" type="button" onClick={() => setEditing(null)}>取消</button>
              <button className="ktj-button ktj-button-navy" type="submit" disabled={busy}>儲存變更</button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  )
}

// 聊天頻道管理：刪除不當訊息、禁言會員、立即廣播與自動廣播規則。
function ChatPanel({ data, reload, notify }) {
  const messages = data?.messages || []
  const broadcasts = data?.broadcasts || []
  const chatOn = data?.enabled !== false
  const [broadcastForm, setBroadcastForm] = useState({ content: '', intervalMinutes: 30 })
  const [instantContent, setInstantContent] = useState('')
  const [muteTarget, setMuteTarget] = useState(null)
  const [muteForm, setMuteForm] = useState({ minutes: 60, reason: '' })
  const [filter, setFilter] = useState('')
  const [busy, setBusy] = useState(false)

  const keyword = filter.trim().toLowerCase()
  const visibleMessages = keyword
    ? messages.filter((message) => `${message.userName} ${message.userEmail} ${message.content}`.toLowerCase().includes(keyword))
    : messages

  async function sendInstant(event) {
    event.preventDefault()
    setBusy(true)
    try {
      await api('/api/admin/chat/broadcast', { method: 'POST', body: JSON.stringify({ content: instantContent }) })
      notify('已發送官方廣播到聊天頻道')
      setInstantContent('')
      reload()
    } catch (error) {
      notify(error.message)
    } finally {
      setBusy(false)
    }
  }

  async function createBroadcast(event) {
    event.preventDefault()
    setBusy(true)
    try {
      await api('/api/admin/chat/broadcasts', {
        method: 'POST',
        body: JSON.stringify({ content: broadcastForm.content, intervalMinutes: Number(broadcastForm.intervalMinutes) }),
      })
      notify('自動廣播規則已建立')
      setBroadcastForm({ content: '', intervalMinutes: 30 })
      reload()
    } catch (error) {
      notify(error.message)
    } finally {
      setBusy(false)
    }
  }

  async function toggleBroadcast(rule) {
    try {
      await api(`/api/admin/chat/broadcasts/${rule.id}`, { method: 'PATCH', body: JSON.stringify({ enabled: !rule.enabled }) })
      notify(rule.enabled ? '自動廣播已停用' : '自動廣播已啟用')
      reload()
    } catch (error) {
      notify(error.message)
    }
  }

  async function deleteBroadcast(rule) {
    if (!window.confirm('確定要刪除這條自動廣播規則嗎？')) return
    try {
      await api(`/api/admin/chat/broadcasts/${rule.id}`, { method: 'DELETE' })
      notify('自動廣播規則已刪除')
      reload()
    } catch (error) {
      notify(error.message)
    }
  }

  async function deleteMessage(message) {
    if (!window.confirm('確定要刪除這則訊息嗎？前台聊天頻道將不再顯示（原始內容仍保留供稽核）。')) return
    try {
      await api(`/api/admin/chat/messages/${message.id}`, { method: 'DELETE' })
      notify('訊息已刪除')
      reload()
    } catch (error) {
      notify(error.message)
    }
  }

  async function submitMute(event) {
    event.preventDefault()
    setBusy(true)
    try {
      const minutes = Number(muteForm.minutes)
      await api(`/api/admin/members/${muteTarget.userId}/chat-mute`, {
        method: 'PATCH',
        body: JSON.stringify({ minutes, reason: muteForm.reason }),
      })
      notify(minutes === 0 ? `已解除 ${muteTarget.userName} 的禁言` : `已對 ${muteTarget.userName} 禁言 ${minutes} 分鐘`)
      setMuteTarget(null)
      setMuteForm({ minutes: 60, reason: '' })
      reload()
    } catch (error) {
      notify(error.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="ad-stack">
      <div className="ad-grid-2">
        <section className="ad-card">
          <div className="ad-card-head">
            <div><h3>立即廣播</h3><p>發送一則官方訊息到前台聊天頻道（顯示為「金探吉官方」）。</p></div>
            <span className={`ktj-pill ${chatOn ? 'ktj-pill-live' : 'ktj-pill-off'}`}>{chatOn ? '聊天頻道開放中' : '聊天頻道已關閉'}</span>
          </div>
          <form className="ad-stack" onSubmit={sendInstant}>
            <Field label="廣播內容" hint="2 至 200 字元，適合宣傳自家遊戲活動。">
              <textarea required minLength="2" maxLength="200" value={instantContent} onChange={(event) => setInstantContent(event.target.value)} placeholder="例：金探吉全新電子館上線，登入即送體驗金！" />
            </Field>
            <div className="ad-form-actions">
              <button className="ktj-button ktj-button-gold" type="submit" disabled={busy}><Send size={14} /> 發送廣播</button>
            </div>
          </form>
        </section>

        <section className="ad-card">
          <div className="ad-card-head">
            <div><h3>新增自動廣播規則</h3><p>啟用後每隔指定分鐘自動在聊天頻道發一次廣告訊息。</p></div>
          </div>
          <form className="ad-form-grid" onSubmit={createBroadcast}>
            <Field label="廣播內容">
              <textarea required minLength="2" maxLength="200" value={broadcastForm.content} onChange={(event) => setBroadcastForm({ ...broadcastForm, content: event.target.value })} placeholder="例：每日簽到送點數，詳情請見官網活動！" />
            </Field>
            <Field label="間隔（分鐘）" hint="1 至 1440 分鐘。">
              <input required type="number" min="1" max="1440" step="1" value={broadcastForm.intervalMinutes} onChange={(event) => setBroadcastForm({ ...broadcastForm, intervalMinutes: event.target.value })} />
            </Field>
            <div className="ad-form-actions">
              <button className="ktj-button ktj-button-navy" type="submit" disabled={busy}>新增自動廣播</button>
            </div>
          </form>
        </section>
      </div>

      <section className="ad-card ad-table-card">
        <div className="ad-card-head">
          <div><h3>自動廣播規則</h3><p>共 {broadcasts.length} 條；到時間會由前台讀取訊息時自動發送。</p></div>
        </div>
        {broadcasts.length === 0 ? (
          <EmptyState icon={<Megaphone size={28} />} title="尚未建立自動廣播" description="使用上方表單新增第一條自動廣播規則。" />
        ) : (
          <div className="ad-table-wrap">
            <table className="ad-table">
              <thead><tr><th>內容</th><th>間隔</th><th>狀態</th><th>上次發送</th><th className="ad-col-actions">管理</th></tr></thead>
              <tbody>
                {broadcasts.map((rule) => (
                  <tr key={rule.id}>
                    <td><strong>{rule.content}</strong></td>
                    <td>每 {rule.intervalMinutes} 分鐘</td>
                    <td><span className={`ktj-pill ${rule.enabled ? 'ktj-pill-live' : 'ktj-pill-off'}`}>{rule.enabled ? '啟用中' : '已停用'}</span></td>
                    <td>{rule.lastSentAt ? formatDateTime(rule.lastSentAt) : '尚未發送'}</td>
                    <td>
                      <div className="ad-row-actions">
                        <button className={`ad-row-button ${rule.enabled ? 'is-danger' : ''}`} type="button" onClick={() => toggleBroadcast(rule)}><Power size={13} /> {rule.enabled ? '停用' : '啟用'}</button>
                        <button className="ad-row-button is-danger" type="button" aria-label="刪除自動廣播" onClick={() => deleteBroadcast(rule)}><Trash2 size={13} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="ad-card ad-table-card">
        <div className="ad-card-head">
          <div><h3>聊天訊息</h3><p>最近 {visibleMessages.length} 則；可刪除不當留言或對發話會員禁言。</p></div>
          <div className="ad-search">
            <Search size={15} />
            <input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="搜尋會員或訊息" aria-label="搜尋聊天訊息" />
          </div>
        </div>
        {visibleMessages.length === 0 ? (
          <EmptyState icon={<MessageSquare size={28} />} title="目前沒有聊天訊息" description="會員在前台聊天頻道發言後會顯示於此。" />
        ) : (
          <div className="ad-table-wrap">
            <table className="ad-table">
              <thead><tr><th>時間</th><th>類型</th><th>發話者</th><th>內容</th><th>狀態</th><th className="ad-col-actions">管理</th></tr></thead>
              <tbody>
                {visibleMessages.map((message) => (
                  <tr key={message.id}>
                    <td>{formatDateTime(message.createdAt)}</td>
                    <td>{message.kind === 'broadcast' ? <span className="ktj-pill ktj-pill-warn">官方廣播</span> : <span className="ktj-pill ktj-pill-off">玩家留言</span>}</td>
                    <td>
                      <strong>{message.userName}</strong>
                      {message.userEmail && <small className="ad-cell-note">{message.userEmail}</small>}
                    </td>
                    <td>{message.content}</td>
                    <td>{message.isDeleted ? <span className="ad-cell-note">已刪除{message.deletedBy ? `（${message.deletedBy}）` : ''}</span> : '顯示中'}</td>
                    <td>
                      <div className="ad-row-actions">
                        {!message.isDeleted && (
                          <button className="ad-row-button is-danger" type="button" onClick={() => deleteMessage(message)}><Trash2 size={13} /> 刪除</button>
                        )}
                        {message.kind === 'user' && message.userId && (
                          <button className="ad-row-button" type="button" onClick={() => { setMuteTarget(message); setMuteForm({ minutes: 60, reason: '' }) }}><Ban size={13} /> 禁言</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {muteTarget && (
        <Dialog title={`禁言 ${muteTarget.userName}`} eyebrow={`MEMBER #${muteTarget.userId}`} onClose={() => setMuteTarget(null)}>
          <form className="ad-stack" onSubmit={submitMute}>
            <Field label="禁言時間（分鐘）" hint="0 表示解除禁言；最多 43,200 分鐘（30 天）。">
              <input required type="number" min="0" max="43200" step="1" value={muteForm.minutes} onChange={(event) => setMuteForm({ ...muteForm, minutes: event.target.value })} />
            </Field>
            <Field label="禁言原因" hint="會寫入操作紀錄，選填。">
              <input maxLength="120" value={muteForm.reason} onChange={(event) => setMuteForm({ ...muteForm, reason: event.target.value })} placeholder="例：張貼廣告訊息" />
            </Field>
            <div className="ad-form-actions">
              <button className="ktj-button ktj-button-outline" type="button" onClick={() => setMuteTarget(null)}>取消</button>
              <button className="ktj-button ktj-button-navy" type="submit" disabled={busy}>確認禁言</button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  )
}

export default App
