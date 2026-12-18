# 三平台架構

## 1. 切分原則

客戶需求（2025-11 討論）將原本的單一網站拆成三個網址：

1. **官方網站**：給搜尋而來的訪客，放遊戲說明、玩法、活動與品牌資訊，不做會員登入與遊戲操作。
2. **前台遊戲平台**：會員註冊／登入、儲值、瀏覽大廳、啟動遊戲、查詢點數與推薦。
3. **後台管理系統**：工作人員設定前台遊戲內容、活動、會員與點數。

因此程式碼以「一個 API ＋ 三個前端」組成。三個前端各自獨立建置、可各自部署到不同網域，但共用同一份會員資料與遊戲目錄，避免資料不同步。

## 2. 系統架構

```mermaid
flowchart LR
  subgraph 前端
    O[官方網站<br/>src/ · 4173]
    P[前台遊戲平台<br/>apps/player · 5174]
    A[後台管理系統<br/>apps/admin · 5175]
  end

  subgraph 伺服器
    API[Express API<br/>server/api.js]
    DB[(SQLite<br/>users / games / wallet_ledger<br/>banners / referrals<br/>settings / admin_audit_logs)]
    ASSETS[/public/assets<br/>共用圖示與品牌素材/]
  end

  O -->|導流| P
  O -->|管理員捷徑| A
  P -->|/api| API
  A -->|/api| API
  API --> DB
  O --- ASSETS
  P --- ASSETS
  A --- ASSETS
```

- 開發模式：`npm run dev` 啟動 API＋官網（Vite middleware，4173），另起前台（5174）與後台（5175）的 Vite，兩者以 proxy 將 `/api` 轉到 4173。
- 正式模式：`server/index.js` 同時啟動四個監聽埠（官網、前台、後台、API），每個網站服務都掛載同一份 API 與 `/assets`。

## 3. 目錄與責任

| 路徑 | 責任 |
| --- | --- |
| `src/App.jsx`、`src/App.css` | 官方網站 UI；僅保留品牌／遊戲介紹頁，會員按鈕導向 `VITE_PLAYER_URL`，管理員導向 `VITE_ADMIN_URL` |
| `apps/player/src/App.jsx` | 前台登入、大廳、錢包、推薦、會員中心、遊戲畫面 |
| `apps/admin/src/App.jsx` | 後台登入、總覽、遊戲目錄、會員、公告、推薦、操作紀錄、設定 |
| `packages/shared/api.js` | `fetch` 封裝（`credentials: include`）、點數與時間格式化、三平台網址 |
| `packages/shared/legal.js` | 隱私權政策／服務條款條文與網址解析（`/privacy`、`/terms`）；官網與前台共用同一份內容 |
| `packages/shared/theme.css` | 共用色票、按鈕、表單、Dialog、Toast |
| `server/api.js` | 全部 API、CORS、Cookie、Session、權限與稽核 |
| `server/database.js` | 建表、欄位遷移（`is_active`、`description`、`launch_url`、`sort_order`）、密碼雜湊 |

## 4. 登入與跨網域

```mermaid
sequenceDiagram
  participant U as 會員
  participant P as 前台 (play.ktj888.com)
  participant API as API
  participant A as 後台 (admin.ktj888.com)

  U->>P: 輸入帳密
  P->>API: POST /api/auth/login
  API-->>P: Set-Cookie kingtanji_session<br/>HttpOnly + Domain=.ktj888.com
  P->>API: GET /api/me（自動帶 Cookie）
  API-->>P: user
  Note over A: 同一父網域的 Cookie 會一併送出
  A->>API: GET /api/me → 檢查 role = admin
```

- Session 只存 token 的 SHA-256（`sessions.token_hash`），不存明文。
- `COOKIE_DOMAIN` 讓三個子網域共用登入；`COOKIE_SAMESITE=lax` 在子網域間可行，若三個平台跨不同註冊網域則需 `none` + HTTPS。
- `CORS_ORIGINS` 僅允許清單中的來源攜帶 Cookie；其他來源不會取得 `Access-Control-Allow-Origin`。
- 後台 API 統一掛在 `/api/admin`，先經過 `requireUser` 再檢查 `role === 'admin'`。

## 5. 遊戲與點數流程

```mermaid
flowchart TD
  A[後台：新增遊戲] --> B[PATCH 上架 + 設定 launchUrl]
  B --> C[前台 /api/games 取得上架遊戲]
  C --> D[會員點擊遊戲]
  D --> E{POST /api/games/:id/launch}
  E -->|有 launchUrl| F[以 iframe 載入供應商遊戲]
  E -->|沒有 launchUrl| G[顯示尚未串接提示]
  D --> H[錢包：測試儲值 / 管理員調整]
  H --> I[(wallet_ledger 交易紀錄)]
  I --> J[餘額與帳本即時更新]
```

- 點數異動一律透過 `addPoints()` 以 SQLite 交易同時更新 `users.points` 與 `wallet_ledger`，避免餘額與帳本不一致。
- 手機綁定獎勵（見第 12 節）也在同一個交易內完成「寫入手機 → 派點 → 升 VIP」，失敗時一起回滾。
- 管理員每次異動都會寫入 `admin_audit_logs`（操作者、動作、目標、說明），可於後台「操作紀錄」查詢。
- 維護模式（`settings.maintenanceMode=1`）會讓啟動遊戲回傳 423，前台顯示維護提示。

## 6. 資料模型

| 資料表 | 用途 |
| --- | --- |
| `users` | 會員與管理員；`role`、`points`、`referral_code`、`is_active`、`account_status`（active／suspended／closed）、`phone`、`vip_level`、`phone_bonus_claimed_at`、`chat_muted_until`、`chat_mute_reason` |
| `sessions` | 登入 token 雜湊與到期時間 |
| `wallet_ledger` | 點數異動帳本（測試儲值、管理員調整、手機綁定獎勵、儲值彩金 `deposit_bonus`、後台派彩金 `admin_bonus`、遊戲下注與派彩） |
| `games` | 遊戲目錄；`is_enabled`、`launch_url`、`sort_order`、`artwork` |
| `banners` | 活動公告（官網與前台共用） |
| `referrals` | 推薦關係與獎勵狀態 |
| `settings` | 前台公告、維護模式、手機綁定獎勵、VIP 自動升級條件（`vipAutoUpgradeEnabled`／`vipFirstDepositLevel`／`vipDepositThresholds`／`vipBetThresholds`）、點數匯率、聊天頻道開關（`chatEnabled`） |
| `admin_audit_logs` | 後台操作稽核 |
| `payment_callbacks` | 外部金流／供應商回調原始電文（含 GASH 主動通知） |
| `gash_orders` | GASH 儲值訂單：`COID`、金額、點數、`PAY_STATUS`、`RRN`、ERPC 驗證與請款狀態 |
| `gash_events` | GASH 每筆事件（CREATE／REDIRECT／RETURN／NOTIFY／QUERY／SETTLE）與電文 |
| `deposit_bonus_rules` | 儲值彩金規則：`kind`（first／each）、`min_amount`、`reward_type`（percent／fixed）、`reward_value`、`max_reward_points`、`is_enabled` |
| `deposit_bonus_claims` | 彩金發放紀錄：`UNIQUE(rule_id, order_id)` 保證同一訂單同一規則只發一次 |
| `chat_messages` | 聊天頻道訊息：`kind`（user／broadcast）、`content`、`is_deleted`、`deleted_by`（軟刪除，保留稽核） |
| `chat_broadcasts` | 自動廣播規則：`content`、`interval_minutes`、`is_enabled`、`last_sent_at` |

## 7. PGA 供應商整合

正式站原本已在單一平台版本中串接 PGA（遊戲聚合商），三平台版本已將其合併：

```mermaid
sequenceDiagram
  participant P as 前台
  participant API
  participant PGA as PGA API
  P->>API: GET /api/game/catalog
  API->>PGA: /providers、/games（每小時同步快取）
  P->>API: POST /api/game/launch { gameCode }
  API->>PGA: /launch（HMAC 簽章）
  PGA-->>API: gameUrl
  API-->>P: gameUrl（另開視窗）
  PGA->>API: /api/pga/wallet/transaction（簽章驗證）
  API->>API: 下注／派彩寫入 wallet_ledger 與 pga_wallet_transactions
```

- 簽章：`X-Agg-Timestamp` + `X-Agg-Signature`（HMAC-SHA256），時間誤差 5 分鐘內，且以原始 body 驗簽。
- 幣別：`PGA_CURRENCY` 必須是供應商端代碼 `NTD`（預設值）；`/providers`、`/games` 回傳的 `currencies` 不含 `NTD` 的廠商與遊戲會在同步與讀取目錄時被過濾，避免玩家點進去才收到 `CURRENCY_NOT_SUPPORTED`。
- 錢包模式：`PGA_WALLET_MODE=SEAMLESS` 直接扣站內點數；其他模式需先轉入遊戲錢包（`pga_transfers`），失敗會自動退款並可向 PGA 對帳。
- 廠商計價單位：多數廠商與站台幣別 `NTD` 1:1，但 **bole 在 PGA 端是 `TWD2`（1 TWD = 1000 單位）**，且錢包回調只帶 `currency: NTD` 與 `gameCode`。
  - `pgaAmountScale(gameCode)`（`server/pga.js`）依 gameCode 前綴回傳倍率：`bole` → `1000`，其餘 → `1`。
  - 回 `balance` 時乘上倍率（9,675 點 → 96.75 NTD → 回 `96750.00`），收到 `debit`／`credit` 時先除以倍率再換算點數（bole 下注 800 = 0.8 TWD = 80 點）。
  - 若漏了這層：bole 會把 96.75 當成 0.0967，低於最低金額 1000（TWD2）就開不了局。
  - bole 遊戲介面的金額也是 TWD2 單位，`96,750` 代表 96.75 元，房間底注 `1K` 代表 1 元。
- 目錄：`pga_games` / `pga_providers` 每小時同步一次，後台可手動同步。
- 金流回調：`/api/payment/callback` 會保存原始電文到 `payment_callbacks`；若內容是 GASH 主動通知（`data` 解碼後為 `<TRANS>`），會轉交 GASH 流程處理並回覆 `@RRN|S`。

## 7.1 GASH POINT 線上儲值（GPS）

點數儲值由樂點 GASH POINT GPS 收款，模組在 `server/gash.js`（不含任何 Express 路由，方便單獨測試）。

```mermaid
sequenceDiagram
  participant P as 前台錢包
  participant API
  participant GPS as GPS（order.aspx）
  participant PA as 付款通路
  P->>API: POST /api/payment/gash/orders {amount}
  API->>API: 建立 gash_orders（PENDING）
  P->>API: GET /api/payment/gash/checkout/:orderId
  API-->>P: HTML（ERQC + BASE64(XML) 自動 POST）
  P->>GPS: POST data
  GPS->>P: 付款方式頁
  P->>PA: 完成付款
  PA->>GPS: 付款結果
  GPS->>API: POST /api/payment/gash/return（BASE64 電文）
  API->>API: 驗 ERPC／CID／CUID／AMOUNT，入帳（防重複）
  API->>GPS: settle.asmx 請款
  API-->>P: 導回 /?view=wallet&gash=ok
```

- 壓碼：`ERQC`／`ERPC` 皆為 `BASE64(SHA1(BASE64(3DES-CBC(資料))))`，金鑰為樂點提供的 BASE64 `$k`／`$v`。
- 交易請求固定 `ORDER_TYPE=E`（不指定付款通路）、`MSG_TYPE=0100`、`PCODE=300000`，且必帶唯一的 `USER_ACCTID`（風控要求，本站用 `ktj{userId}`）。
- 入帳條件：`PAY_STATUS=S`、`RCODE=0000`、`ERPC` 驗證通過，且回傳 `CID`／`CUID`／`AMOUNT` 與本地訂單一致；重複回傳不再給點。
- 請款：交易成功後必須呼叫 `settle.asmx`（`MSG_TYPE=0500`），失敗（`9004/9997/9998/9999`）由批次重試。
- 對帳：每 `GASH_RECONCILE_INTERVAL_MS`（預設 10 分鐘）查詢 3 分鐘前～2 小時內的 `PENDING` 訂單（`checkorder.asmx`，`PCODE=200000`）。
- 狀態：`PENDING`（未確認）→ `SUCCESS`（已入帳）／`FAILED`／`REJECTED`（參數不符）／`CHARGEBACK`（已調退，需人工處理點數）。
- 主動通知僅為輔助，給點仍以 `RETURN_URL` 為主（說明書 3.3 備註 2）。

## 8. 部署決策

- **單一 API**：三平台共用會員、點數與遊戲資料，維持單一寫入來源。
- **共用素材不重複打包**：`public/` 約 94MB，前台／後台建置時 `publicDir: false`，由伺服器統一提供 `/assets`；避免每次 build 複製三份。
- **埠號**：官網 4173、前台 5174、後台 5175、API 4000。5174／5175 避開本機常被其他工具佔用的 4174／4175。
- **前端 API 位址**：預設同源（`VITE_API_URL` 留空），需要拆到 CDN 時再設定絕對網址。
- **TLS 終結在 Apache**：Node 只聽 127.0.0.1 以外的 0.0.0.0 內網埠，對外僅 Apache 80／443（雲端安全群組未開 4173／5174／5175／4000）。
- **vhost 對應**（`/usr/local/apache/conf/vhost/`）：
  | 網域 | 後端 |
  |---|---|
  | `ktj.ktj888.com` | `127.0.0.1:4173` |
  | `play.ktj888.com` | `127.0.0.1:5174` |
  | `admin.ktj888.com` | `127.0.0.1:5175` |
- **憑證**：acme.sh（`--home /root/.acme.sh`，webroot `/var/www/letsencrypt`）。`play.ktj888.com` 一張憑證含 SAN `admin.ktj888.com`，安裝到 `conf/ssl/play.ktj888.com.{crt,key}`；`ktj.ktj888.com` 為獨立憑證。兩者都由 root cron `acme.sh --cron` 續約並 `systemctl reload httpd`。
- **三個 vhost 的 `:80` 皆保留 `/.well-known/acme-challenge/` 再 301 到 HTTPS**，不可整段改寫否則續約會失敗。

## 9. 法務頁（`/privacy`、`/terms`）

LINE Login Channel 的 **Privacy policy URL** 與 **Terms of use URL** 必須是公開可讀的 HTTPS 網址，因此官網與前台各提供兩個實體路徑：

| 路徑 | 內容 | 需要登入 |
| --- | --- | --- |
| `/privacy` | 隱私權政策（含 LINE 登入個資說明、Cookie、當事人權利） | 否 |
| `/terms` | 服務條款（會員資格、LINE 帳號綁定、點數、儲值、停權、準據法） | 否 |

- 條文集中在 `packages/shared/legal.js`，兩個前端共用，避免同一份文件出現兩種版本；官網改用 `@shared` 別名匯入。
- 三個 SPA 都採 history fallback，重新整理或直接開啟 `/privacy`、`/terms` 會回傳 `index.html`（開發模式：Vite middleware／`server/index.js`；正式模式：`createSiteServer` 的 catch-all）。
- 官網另接受 `?page=privacy`／`?page=terms` 舊式寫法；footer 的「隱私權政策／服務條款」按鈕改為導向實體路徑並以 `history.pushState` 同步網址，其餘條文（免責聲明、遊戲規章）仍以彈窗呈現。
- 前台在登入權限判斷之前攔截法務頁，未登入也能閱讀；登入頁與 footer 皆加入兩個連結。
- 部署後填入 LINE Developers 的網址：`https://ktj.ktj888.com/privacy`、`https://ktj.ktj888.com/terms`（或前台 `https://play.ktj888.com/privacy`、`/terms`）。

## 10. LINE Login（官網）

官網（`ktj.ktj888.com`）提供「使用 LINE 登入」，走標準 Authorization Code Flow，Channel secret 只留在伺服器端。

```mermaid
sequenceDiagram
  participant U as 使用者
  participant W as 官網 ktj.ktj888.com
  participant API as Express /api
  participant L as LINE Platform
  U->>W: 點「LINE 登入」
  W->>API: GET /api/auth/line
  API-->>U: 302 到 access.line.me + state Cookie（10 分鐘）
  U->>L: 登入 LINE 並同意授權
  L-->>API: GET /api/auth/line/callback?code&state
  API->>API: 比對 state → 以 line_user_id 建／取會員
  API->>L: POST /oauth2/v2.1/token（client_secret）
  L-->>API: access_token
  API->>L: GET /v2/profile
  L-->>API: userId / displayName / pictureUrl
  API-->>U: Set-Cookie kingtanji_session + 302 /?line=ok
```

- 端點：`GET /api/auth/line`（發起）、`GET /api/auth/line/callback`（回呼）；兩者都有 `express-rate-limit`（15 分鐘 30 次）。
- CSRF：發起時寫入 `ktj_line_state`（HttpOnly、SameSite=Lax、10 分鐘），回呼以 `timingSafeEqual` 比對，不符即導回 `/?line=state`。
- 使用者取消或授權失敗時，以 `/?line=cancelled|token|profile|inactive|error` 導回，官網讀 `line` 參數顯示提示並以 `history.replaceState` 清掉參數。
- 資料庫：`users.line_user_id`（部分唯一索引，一個 LINE 帳號只能綁一個會員）、`users.line_picture_url`。首次登入自動建立帳號，`email` 使用 `line-{userId}@line.local` 佔位、密碼存隨機值（只能用 LINE 登入）；`toPublicUser` 回傳 `lineLinked`，前台會員中心改顯示「以 LINE 登入」。
- 環境變數：`LINE_CHANNEL_ID`、`LINE_CHANNEL_SECRET`、`LINE_CALLBACK_URL`（留空時以請求網域自動組出）。
- **LINE 後台的 Callback URL 必須與實際要求完全一致**，否則 LINE 會回 `400 Invalid redirect_uri`：
  | 環境 | Callback URL |
  | --- | --- |
  | 正式 | `https://ktj.ktj888.com/api/auth/line/callback` |
  | 本機開發 | `http://localhost:4173/api/auth/line/callback` |
- session cookie 沿用 `COOKIE_DOMAIN=.ktj888.com`，因此官網完成 LINE 登入後，`play`／`admin` 子網域也同步登入。
- 既有以電子郵件註冊的會員若要改用 LINE 登入，目前需由客服手動綁定 `users.line_user_id`（尚未提供自助綁定流程）。

## 11. 簡訊驗證碼登入

帳號規則：**手機必須先綁定會員才能登入**（由客服／管理員在後台綁定），不自助註冊。

```mermaid
sequenceDiagram
  participant U as 使用者
  participant W as 官網／前台
  participant API as Express /api
  participant S as 簡訊商
  U->>W: 輸入手機 → 取得驗證碼
  W->>API: POST /api/auth/sms/request { phone }
  API->>API: 檢查 phone 已綁定會員、冷卻 60 秒、每小時 5 封
  API->>S: server/sms.js 送出驗證碼
  S-->>U: 簡訊（6 位數，5 分鐘有效）
  U->>API: POST /api/auth/sms/verify { phone, code }
  API->>API: 比對雜湊、錯 5 次失效
  API-->>U: Set-Cookie kingtanji_session
```

- 資料表 `sms_codes`：只存 `sha256(phone:code)` 雜湊、嘗試次數、到期時間與來源 IP，不存明文驗證碼。
- 手機欄位：`users.phone`（唯一索引），以 `0912345678` 形式儲存，接受 `+886`／`886` 前綴並自動正規化。
- 端點：`POST /api/auth/sms/request`、`POST /api/auth/sms/verify`；另有 `GET /api/auth/methods` 讓前端決定是否顯示「手機登入」頁籤。
- 簡訊發送：`server/sms.js` 以 `SMS_PROVIDER` 切換 `mock`／`mitake`（三竹 SmSend）／`every8d`（互動資通），金鑰為 `SMS_ACCOUNT`、`SMS_PASSWORD`、`SMS_SENDER`、`SMS_API_URL`。
- 未設定簡訊商時 `sms: false`，兩站登入頁籤自動隱藏；開發環境或 `SMS_DEV_ECHO=1` 時 API 會回傳 `devCode` 供測試。
- 前台／官網共用 `packages/shared/SmsLoginForm.jsx`（＋`sms-login.css`），樣式自帶不依賴 theme.css。
- 後台：`PATCH /api/admin/members/:id/phone`（空白代表解除綁定），並寫入 `member.bind_phone`／`member.unbind_phone` 稽核紀錄。
- 綁定成功後會套用「手機綁定獎勵」（派點與升 VIP），詳見第 12 節。

## 12. 手機綁定獎勵與 VIP 等級

後台「系統設定 → 手機綁定獎勵」決定綁定成功後的行為，前台會員中心即時套用，不需重新建置：

```mermaid
flowchart LR
  A[會員綁定手機] --> B{後台設定}
  B -->|phoneBindBonusEnabled=1| C[自動派點 + wallet_ledger phone_bind_bonus]
  B -->|phoneBindVipLevel > 目前等級| D[users.vip_level 升級]
  C --> E[API 回傳 reward]
  D --> E
  E --> F[前台提示：獲得 N 點／升級 VIPn]
```

- 設定鍵：`phoneBindBonusEnabled`（預設 `1`）、`phoneBindBonusPoints`（預設 `10000`，0～1,000,000）、`phoneBindVipLevel`（預設 `2`，0～6，`0` 表示不升級）。
- 派點只用一次：`users.phone_bonus_claimed_at` 有值就不再自動發；客服可用 `POST /api/admin/members/:id/phone-bonus/reset` 清除註記。
- VIP 只升不降：`grantPhoneBindRewards()` 只在設定等級高於目前等級時更新 `users.vip_level`，解除綁定與重複綁定都不會降級。
- 觸發點：`POST /api/me/phone/verify`（前台自助）與 `PATCH /api/admin/members/:id/phone`（後台客服）皆呼叫 `grantPhoneBindRewards()`，並以 `member.self_bind_phone`／`member.bind_phone` 記錄稽核（含派點與升級結果）。
- 手動調整：`PATCH /api/admin/members/:id/vip` 可直接設 1～6（6 為 `VVIP`），稽核動作為 `member.vip_level`。
- 前台讀取：`GET /api/site` 回傳 `settings.phoneBind`，`GET /api/me` 與登入回應帶 `vipLevel`／`vipLabel`。

## 13. 點數匯率（後台設定）

站內點數與幣別的換算全部由後台「系統設定 → 點數匯率」維護，不再依賴 `.env`，也**不需要重啟服務**：

| 設定鍵 | 用途 | 影響位置 |
| --- | --- | --- |
| `pointsPerCurrency` | 1 單位遊戲幣別（NTD）可換得的點數 | `/api/game/config`、轉入／轉出遊戲錢包、PGA 下注與派彩換算（`pointsToAmount`／`amountToPoints`） |
| `pointsPerTwd` | 1 TWD 可換得的點數 | `/api/payment/gash/config`、建立 GASH 訂單時的點數（`amountToGashPoints`）、後台訂單列表 |

- 讀寫模組：`server/settings.js`（`getSetting`／`getSettingInt`／`setSettings`），每次換算都讀 `settings` 表，因此後台改完下一個請求就生效。
- 環境變數 `PGA_POINTS_PER_CURRENCY`、`GASH_POINTS_PER_TWD` 已停用（寫在 `.env` 不會生效），避免同一件事有兩個設定來源；預設值固定為 `100`，寫在 `server/database.js` 的 `settingsDefaults`。
- 驗證：`PATCH /api/admin/settings` 接受兩鍵，須為 1 至 100,000 的整數，並寫入 `settings.update` 稽核。
- 已成立的訂單（`gash_orders.points`）與既有會員點數不會回溯；兩鍵建議設為相同值，避免「儲值拿到的點數」與「進遊戲換回的錢」比例不一致。

## 14. VIP 自動升級制度（後台設定）

VIP 條件取自官網的 VIP 條件表（累積儲值／累積押注），由後台「系統設定 → VIP 制度（自動升級）」維護：

| 設定鍵（`settings`） | 預設 | 說明 |
| --- | --- | --- |
| `vipAutoUpgradeEnabled` | `1` | 是否啟用自動升級（關閉後只保留手機綁定與後台手動調整） |
| `vipFirstDepositLevel` | `3` | 首儲保底等級（0～6；`0` 表示不升級） |
| `vipDepositThresholds` | JSON `[{level:3,amount:1000}, …, {level:6,amount:20000}]` | 各級每月累積儲值門檻（TWD） |
| `vipBetThresholds` | JSON `[{level:3,points:5000000}, …, {level:6,points:80000000}]` | 各級每月累積押注門檻（點） |

- 計算週期為當月（UTC 月份）：累積儲值 = `gash_orders` 當月 `status='SUCCESS'` 金額合計；累積押注 = `wallet_ledger` 當月 `entry_type='game_bet'` 扣點合計。
- 觸發點：GASH 儲值入帳成功（`applyGashTrans`）、遊戲下注交易完成後（`handlePgaTransaction`）呼叫 `applyVipAutoUpgrade()`；**只升不降**，未達門檻不會降級。
- 門檻可自由調整（含設 `0` 停用該級條件）；驗證：`PATCH /api/admin/settings` 接受四鍵，門檻需為 `level` 3～6、非負整數，寫入 `settings.update` 稽核。
- 提醒：本制度只計算當下條件的即時升級，不會於月初自動重算降級（沿用「只升不降」原則）。

## 15. 儲值送彩金（後台規則）

會員 GASH 儲值成功入帳時，依啟用中的規則自動計算彩金並寫入點數帳本（`entry_type='deposit_bonus'`）：

- 規則欄位：`name`、`kind`（`first` 首儲／`each` 每筆）、`min_amount`（儲值門檻 TWD）、`reward_type`（`percent` 儲值金額百分比／`fixed` 固定點數）、`reward_value`、`max_reward_points`（上限，0 不設限）、`is_enabled`。
- 例：`kind=first, min_amount=150, reward_type=percent, reward_value=10` → 首次儲值 150 元送 15 元彩金，依 `pointsPerTwd` 換算為 1,500 點。
- 防重複：`deposit_bonus_claims(rule_id, order_id)` 唯一鍵；同一筆訂單套用多條規則依序發放。
- 首儲判定：該會員在本筆訂單之外沒有其他 `status='SUCCESS'` 的 `gash_orders`。
- 後台：`GET/POST/PATCH/DELETE /api/admin/deposit-bonus[/:id]`，回傳最近 50 筆發放紀錄；稽核動作 `deposit_bonus.create`／`update`／`delete`。
- 發放與 VIP 升級都在同一個入帳交易中完成，失敗時一起回滾。

## 16. 聊天頻道與後台管理

前台新增「聊天頻道」分頁（公共聊天室，登入會員皆可發言）：

- `GET /api/chat/messages`：最近 60 則未刪除訊息（含官方廣播），並回傳 `chat: { enabled, mutedUntil, mutedReason }`；讀取時順便觸發到期的自動廣播（不需額外計時器）。
- `POST /api/chat/messages`：內容 1～200 字；開啟中才可發送、被禁言回 403、同會員 3 秒內重複發送回 429。
- `GET /api/site` 回傳 `settings.chat.enabled`；後台關閉聊天（`chatEnabled=0`）後前台自動隱藏入口且 API 拒絕發言。
- 官方廣播（`kind='broadcast'`，`user_id` 為 NULL）：前台以「金探吉官方」與不同樣式顯示。
- 後台「聊天管理」：
  - 訊息列表 `GET /api/admin/chat/messages`、軟刪除 `DELETE /api/admin/chat/messages/:id`（保留原內容、刪除者與 `chat.delete` 稽核）。
  - 禁言 `PATCH /api/admin/members/:id/chat-mute`（`minutes` 0～43,200，0 為解除），寫入 `users.chat_muted_until`（UTC）；會員列表／明細同步顯示禁言狀態。
  - 立即廣播 `POST /api/admin/chat/broadcast`；自動廣播規則 `GET/POST/PATCH/DELETE /api/admin/chat/broadcasts[/:id]`（`interval_minutes` 1～1440，依 `last_sent_at` 到期時由前台讀取訊息觸發）。
