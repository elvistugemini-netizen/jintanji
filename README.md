# 金探吉三平台

金探吉依營運需求拆成三個獨立平台，共用同一套會員與營運資料：

| 平台 | 程式目錄 | 開發網址 | 職責 |
| --- | --- | --- | --- |
| 官方網站 | `src/`（專案根目錄） | <http://localhost:4173> | 品牌介紹、遊戲介紹、活動公告、攻略、VIP 說明、操作說明與設計稿。提供給搜尋而來的訪客，導流到前台遊戲平台。 |
| 前台遊戲平台 | `apps/player/` | <http://localhost:5174> | 會員註冊／登入、PGA 合作廠商遊戲目錄、遊戲啟動、遊戲錢包轉入轉出、點數儲值（測試）、點數紀錄、推薦好友、會員中心（含手機綁定與 VIP 等級）。 |
| 後台管理系統 | `apps/admin/` | <http://localhost:5175> | 工作人員登入、營運總覽、遊戲目錄、活動公告、會員點數與帳本、VIP 等級與手機綁定獎勵、推薦紀錄、操作紀錄、系統設定與工作人員帳號。 |

三個前端共用 `packages/shared/` 的 API 客戶端、設計語彙與共用元件；後端為單一 Express 服務（`server/`），資料儲存在 SQLite。

```
kingtanji-web/
├─ src/                  # 官方網站（React SPA）
├─ apps/
│  ├─ player/            # 前台遊戲平台（React SPA）
│  └─ admin/             # 後台管理系統（React SPA）
├─ packages/shared/      # 共用 API 客戶端、法務條文（legal.js）、theme.css、UI 元件
├─ server/
│  ├─ api.js             # 所有 API 路由（含 CORS、跨網域 Cookie、稽核）
│  ├─ database.js        # SQLite schema、遷移與密碼雜湊
│  ├─ index.js           # 開發／正式環境啟動入口
│  └─ seed.js            # 展示遊戲資料
├─ public/               # 三平台共用的遊戲圖示與品牌素材（約 90MB，不重複打包）
├─ scripts/dev.mjs       # 一鍵啟動三個平台
└─ docs/                 # 架構與進度文件
```

## 開發環境

- Node.js 22.13 或更新版本
- SQLite 資料庫會在第一次啟動時建立

```sh
npm install
cp .env.example .env
# 編輯 .env：設定 ADMIN_EMAIL、ADMIN_PASSWORD（至少 12 字元）
npm run dev
```

`npm run dev` 會同時啟動：

- API＋官方網站：<http://localhost:4173>
- 前台遊戲平台：<http://localhost:5174>
- 後台管理系統：<http://localhost:5175>

資料庫中還沒有遊戲時，可寫入展示資料（各分類 4 款，皆為未串接供應商的展示項目）：

```sh
npm run seed:demo              # 只在 games 表為空時寫入
npm run seed:demo -- --force   # 清空後重新寫入（會刪除既有遊戲目錄）
```

管理員帳號會在資料庫中尚未存在時，以 `ADMIN_EMAIL` / `ADMIN_PASSWORD` 建立；以後台帳號登入 <http://localhost:5175> 即可管理。前台會員可在 <http://localhost:5174> 註冊。

單獨啟動個別平台：

```sh
npm run dev:api        # API＋官網（4173）
npm run dev:player     # 前台（需 API 已啟動）
npm run dev:admin      # 後台（需 API 已啟動）
npm run dev:official   # 官網改用獨立 Vite（5180，代理 /api 到 4173）
```

## 建置與正式環境

```sh
npm run lint
npm run build          # 依序建置官網、前台、後台
NODE_ENV=production npm start
```

正式模式會由同一個 Node 程序啟動四個服務：

| 服務 | 預設連接埠 | 內容 |
| --- | --- | --- |
| 官方網站 | `OFFICIAL_PORT`（4173） | `dist/` |
| 前台遊戲平台 | `PLAYER_PORT`（5174） | `apps/player/dist/` |
| 後台管理系統 | `ADMIN_PORT`（5175） | `apps/admin/dist/` |
| API | `API_PORT`（4000） | `/api/*` |

每個網站服務都同時掛載 `/api` 與 `/assets`，因此三個網域可各自同源呼叫 API。若以 Nginx／CDN 拆開部署，記得把 `/api` 反向代理到 API 服務，並在三個前端建置時設定 `VITE_API_URL`（留空代表同源）。

### 正式網域與登入

三個平台建議使用同一父網域的不同子網域，例如：

- `https://ktj.ktj888.com`（官網）
- `https://play.ktj888.com`（前台）
- `https://admin.ktj888.com`（後台）

此時請設定：

```env
COOKIE_DOMAIN=.ktj888.com
COOKIE_SAMESITE=lax
CORS_ORIGINS=https://ktj.ktj888.com,https://play.ktj888.com,https://admin.ktj888.com
VITE_OFFICIAL_URL=https://ktj.ktj888.com
VITE_PLAYER_URL=https://play.ktj888.com
VITE_ADMIN_URL=https://admin.ktj888.com
```

若三個平台位於完全不同的網域，需改用 `COOKIE_SAMESITE=none` 並強制 HTTPS，同時把所有來源加入 `CORS_ORIGINS`。

### 法務頁（LINE 登入用）

官網與前台都提供免登入的 `/privacy`、`/terms`，內容來自 `packages/shared/legal.js`：

| 網址 | 內容 |
| --- | --- |
| `https://ktj.ktj888.com/privacy`、`https://play.ktj888.com/privacy` | 隱私權政策 |
| `https://ktj.ktj888.com/terms`、`https://play.ktj888.com/terms` | 服務條款 |

LINE Developers 的 Login Channel 直接填入上表任一組 HTTPS 網址即可（建議官網）。修改條文只需改 `packages/shared/legal.js`，兩站同時生效；正式營運前請法務複核草稿。

### LINE 登入

官網（`ktj.ktj888.com`）提供「使用 LINE 登入」，走 Authorization Code Flow，Channel secret 只在伺服器端使用：

1. LINE Developers → Login Channel → Basic settings：把 Channel ID／Channel secret 填入 `.env` 的 `LINE_CHANNEL_ID`／`LINE_CHANNEL_SECRET`。
2. 同一頁的 **Callback URL** 登記（一行一個）：
   - 正式：`https://ktj.ktj888.com/api/auth/line/callback`
   - 本機開發：`http://localhost:4173/api/auth/line/callback`
3. Privacy policy URL／Terms of use URL 填 `/privacy`、`/terms` 的公開網址。
4. `LINE_CALLBACK_URL` 可留空（以請求網域自動組出），正式站建議明確設定為上面的正式網址。

要點：

- 回呼網址必須與 LINE 後台登記的完全相同，否則 LINE 會回 `400 Invalid redirect_uri`。
- 前台（`play.ktj888.com`）登入頁也有「使用 LINE 登入」，導回網址以 `/api/auth/line?returnTo=<前台網址>` 指定；後端只接受白名單來源（`CORS_ORIGINS`、`LINE_RETURN_ORIGINS`、`VITE_*_URL`），導回網址存在 HttpOnly Cookie，不信任 query。
- **Callback URL 不用因前台而新增**（前台發起時仍用同一支 `LINE_CALLBACK_URL`）；只有本機要從前台（5174）測試時，需在 LINE 後台多登記 `http://localhost:5174/api/auth/line/callback`。
- 首次以 LINE 登入會自動建立會員（`email` 為佔位值 `line-{userId}@line.local`，沒有可用密碼，只能以 LINE 登入）。
- Session cookie 沿用 `COOKIE_DOMAIN=.ktj888.com`，官網登入後 `play`／`admin` 同步登入。
- 錯誤會以 `/?line=state|cancelled|token|profile|inactive|error|unavailable` 導回並顯示提示。

### 手機簡訊驗證碼登入

官網與前台都有「手機登入」頁籤（共用 `packages/shared/SmsLoginForm.jsx`），帳號規則為 **必須先綁定手機才能登入**：

1. 綁定：後台 → 會員管理 → 會員明細 → 「簡訊登入用手機」填入手機並儲存（空白送出代表解除綁定）。
   前台會員中心也有「手機綁定」卡：輸入門號 → 簡訊驗證碼 → 完成綁定／解除綁定（`POST /api/me/phone/request`、`/verify`、`DELETE /api/me/phone`）。
2. 登入：輸入手機 → 取得驗證碼 → 輸入 6 位驗證碼即登入（同一個會員 session）。
3. 限制：驗證碼 6 位數、5 分鐘有效；同一門號 60 秒內不可重發、每小時最多 5 封；同一組驗證碼錯 5 次即失效。

簡訊發送由 `server/sms.js` 負責，以 `SMS_PROVIDER` 切換：

| `SMS_PROVIDER` | 說明 |
| --- | --- |
| `mock`（預設） | 只寫伺服器 log、不發送；非正式環境會直接在 API 回傳 `devCode` 方便測試 |
| `mitake` | 三竹 `SmSend`，需 `SMS_ACCOUNT`（username）與 `SMS_PASSWORD`（password） |
| `every8d` | 互動資通，需 `SMS_ACCOUNT`（UID）與 `SMS_PASSWORD`（PWD），可選 `SMS_SENDER`（SB） |

未設定簡訊商（`mock` 且未開 `SMS_DEV_ECHO`）時，`/api/auth/methods` 會回報 `sms: false`，前端兩個登入頁籤自動隱藏，不會出現收不到簡訊的按鈕。

### 手機綁定獎勵與 VIP 等級（後台設定 → 前台生效）

手機綁定成功時，系統會依後台「系統設定 → 手機綁定獎勵」自動派點並升級 VIP；後台存檔後前台即時生效，無需重建置：

| 設定鍵（`settings`） | 預設 | 說明 |
| --- | --- | --- |
| `phoneBindBonusEnabled` | `1` | 是否在綁定時自動派點 |
| `phoneBindBonusPoints` | `10000` | 綁定贈點（0～1,000,000） |
| `phoneBindVipLevel` | `2` | 綁定後升到的 VIP 等級（0～6；`0` 表示不升級） |

- 派點：每個帳號只自動發一次（`users.phone_bonus_claimed_at`），寫入 `wallet_ledger`（`entry_type='phone_bind_bonus'`）；解除再綁不會重複領取。客服可用 `POST /api/admin/members/:id/phone-bonus/reset` 清除註記，讓該會員下次綁定再領一次。
- VIP：`users.vip_level`（1～5 顯示 `VIPn`、6 為 `VVIP`）**只升不降**，解除綁定不會降級；客服可於會員明細用 `PATCH /api/admin/members/:id/vip` 手動調整 1～6。
- 觸發點：前台自助綁定（`POST /api/me/phone/verify`）與後台綁定（`PATCH /api/admin/members/:id/phone`）皆會套用，回應附帶 `reward`（`pointsAwarded`、`vipUpgraded`、`vipLabel`）供前台顯示「獲得 N 點／升級 VIPn」。
- 前台顯示：`GET /api/site` 回傳 `settings.phoneBind`，會員中心 VIP 卡、手機綁定提示與綁定後提示都依此設定動態顯示。

### VIP 自動升級制度（後台設定 → 前台生效）

後台「系統設定 → VIP 制度（自動升級）」依官網 VIP 條件表設定門檻；會員當月累積儲值或累積押注達門檻即自動升級（與自動派彩金一樣在 GASH 入帳交易內完成）：

| 設定鍵（`settings`） | 預設 | 說明 |
| --- | --- | --- |
| `vipAutoUpgradeEnabled` | `1` | 是否啟用自動升級 |
| `vipFirstDepositLevel` | `3` | 首儲保底等級（0～6；`0` 表示不升級） |
| `vipDepositThresholds` | JSON（VIP3 1,000／VIP4 5,000／VIP5 10,000／VVIP 20,000） | 各級每月累積儲值門檻（TWD） |
| `vipBetThresholds` | JSON（VIP3 5,000,000／VIP4 20,000,000／VIP5 50,000,000／VVIP 80,000,000） | 各級每月累積押注門檻（點） |

- 計算週期：當月 GASH 已入帳訂單金額（累積儲值）與 `wallet_ledger` 的 `game_bet` 扣點（累積押注）。
- 觸發點：GASH 儲值入帳成功、PGA 遊戲下注交易完成後；**只升不降**，不會於月初自動降級。
- 門檻填 `0` 表示該條件不啟用；後台調整後下一次儲值或下注即套用。

### 儲值送彩金

後台「儲值彩金」可建立多條規則，會員 GASH 儲值成功入帳時自動發彩金點數（`wallet_ledger.entry_type='deposit_bonus'`）：

- 條件：`first`（首次儲值，每個會員只發一次）或 `each`（每筆儲值符合門檻就發）。
- 彩金：`percent`（儲值金額百分比，例：首次儲值滿 150 元送 10% → 15 元 × 點數匯率 = 1,500 點）或 `fixed`（固定點數）；可設 `max_reward_points` 上限（0 不設限）。
- 同一筆訂單同一條規則只發一次（`deposit_bonus_claims` 唯一鍵）；後台可查看規則列表、啟停用、編輯、刪除與最近 50 筆發放紀錄。

### 會員管理列表快速設定與派彩金

- 會員管理列表可直接下拉設定 **VIP 等級**（1～6）與 **帳號狀態**：正常／停權／關閉帳號；停權與關閉都會立即登出該會員，登入時回傳對應訊息（停權／關閉）。
- 列表「派彩金」按鈕可直接派點給會員（`POST /api/admin/members/:id/bonus`，寫入帳本 `entry_type='admin_bonus'`，需填原因，上限 10,000,000 點）。

### 聊天頻道（前台 → 後台管理）

前台新增「聊天頻道」公共聊天室（登入會員皆可發言，每 5 秒輪詢）；後台「聊天管理」可管理訊息與廣播：

- 前台：`GET /api/chat/messages`、`POST /api/chat/messages`（1～200 字、同一會員 3 秒冷卻、被禁言回 403）；官方廣播以「金探吉官方」與不同樣式顯示。
- 後台聊天管理：「立即廣播」發送官方廣告訊息；「自動廣播規則」可設間隔（1～1440 分鐘）自動發送；訊息列表可刪除不當留言（軟刪除）或對發話會員禁言（0～43,200 分鐘，0 解除）。
- 開關：後台「系統設定 → 聊天頻道」可整體開啟／關閉（`chatEnabled`），關閉後前台隱藏入口且 API 拒絕發言。

### GASH POINT 線上儲值（GPS）

前台「我的錢包」的點數儲值改由 GASH POINT GPS 線上金流收款，模組在 `server/gash.js`，規格依《GPS 線上金流系統介接整合說明書 V22.00》：

1. 會員選金額 → `POST /api/payment/gash/orders` 建立本地訂單（狀態 `PENDING`）。
2. 瀏覽器導向 `GET /api/payment/gash/checkout/:orderId`，由伺服器產生 `ERQC` 壓碼與 BASE64(XML) 電文，自動 POST 到 `order.aspx`。
3. 會員在 GPS 頁面選付款方式並付款（`ORDER_TYPE=E` 不指定付款通路）。
4. GPS 以 POST 回傳 `RETURN_URL`（`/api/payment/gash/return`）；伺服器驗證 `ERPC`、`CID`、`CUID`、`AMOUNT` 後才入帳，並自動呼叫請款 `settle.asmx`。
5. 主動通知（選用）走 `/api/payment/gash/notify` 或 `/api/payment/callback`，回應固定為 `@RRN|S`。
6. 每 10 分鐘批次對帳：查詢 3 分鐘前～2 小時內的 `PENDING` 訂單（`checkorder.asmx`），並重送未完成的請款。

壓碼公式（附件四／附件五）：

```text
ERQC = BASE64(SHA1(BASE64(3DES-CBC(CID + COID + CUID + AMOUNT(14) + PASSWORD))))
ERPC = BASE64(SHA1(BASE64(3DES-CBC(CID + COID + RRN  + CUID + AMOUNT(14) + RCODE))))
```

`AMOUNT` 壓碼時固定為 12 碼整數 + 2 碼小數；`GASH_KEY`／`GASH_IV` 為樂點提供的 BASE64 值，程式會先解碼再 3DES（CBC + PKCS5）。演算法已與官方 Sample Code（PHP 7.1／Python）逐位元交叉驗證。

上線前需向樂點取得 **交易密碼 `$p`（`GASH_PASSWORD`）、密鑰 1 `$k`（`GASH_KEY`）、密鑰 2 `$v`（`GASH_IV`）**；未填入前 `GET /api/payment/gash/config` 回報 `configured:false`，前台顯示「線上儲值尚未開通」，開發環境仍保留測試儲值。

#### 環境與商戶參數

| 環境 | `GASH_ENV` | MID | CID |
| --- | --- | --- | --- |
| 測試 | `stage` | `M1001452` | `C014520004326` |
| 正式 | `production` | `M1001204` | `C012040002678` |

金鑰（`$p`／`$k`／`$v`）在樂點提供的「（商戶名）–正式環境設定資訊.xlsx」內，只填在伺服器 `.env`，切勿寫入版控或前端。

在伺服器上可用內建工具設定（不會把金鑰寫進 shell history 或指令參數）：

```sh
node scripts/set-gash-keys.mjs --check   # 檢查目前 .env 三組金鑰格式，會印出測試 ERQC
node scripts/set-gash-keys.mjs           # 互動輸入 $p / $k / $v（自動備份 .env、驗證 3DES 金鑰長度）
# 或改用環境變數：GASH_PASSWORD=… GASH_KEY=… GASH_IV=… node scripts/set-gash-keys.mjs --from-env
systemctl restart ktj
curl -s https://play.ktj888.com/api/payment/gash/config   # configured 應為 true
```

測試環境只開通「點數卡（PIN）」與「GASH 會員轉點（錢包扣點）」兩類通路；信用卡、WEB ATM、超商即時儲、LINE Pay、電信帳單等全通路需切到正式環境。

#### 正式環境付款通路（PAID）

交易以 `ORDER_TYPE=E` 不指定通路，由 GPS 依會員選擇回傳 `PAID`；後台會顯示通路中文名稱供對帳：

| PAID | 通路 | 風控 |
| --- | --- | --- |
| `BNKB0702` | 國際信用卡（永豐信用卡） | — |
| `BNK80801` | 玉山銀行 WEB ATM | — |
| `BNK80806` | 玉山（時）16 碼虛擬帳號 | — |
| `BNK82204` | 銀聯卡（中信） | — |
| `BNK82246` | Apple Pay（中信） | — |
| `BNK82213` | Google Pay 台灣 Tap Pay（中信） | — |
| `COP7EP01` | 7-11 即時儲 | 啟用 |
| `COPFMP01` | 全家立即儲 | 啟用 |
| `COPHLP01` | 萊爾富即時儲 | 啟用 |
| `COPOKP01` | OK 即時儲 | 啟用 |
| `COPGAM05` | PINHALL_Mobile（GASH 點數） | — |
| `COPGAM09` | 錢包扣點（帳號綁定） | 啟用 |
| `COPLPC01` | LINE Pay | — |
| `GPBNK13` | 橘子支行動支付（全通路） | — |
| `TELCHT21` | 中華電信 QR 碼支付 | — |
| `TELFET01` | 遠傳電信一般型 | — |
| `TELTCC01` | 台灣大哥大一般型 | — |

超商即時儲與錢包扣點預設啟用 GASH 風控（黑白名單、IP、單小時金額／次數、OTP），因此每筆交易都必須帶唯一 `USER_ACCTID`（本站用 `ktj{userId}`，已內建）；若交易被導向風控 OTP 頁面，回覆樂點的 Base64 表單需附該頁截圖。

後台 → 「GASH 儲值」可檢視訂單、手動查單／補請款、立即觸發批次對帳，並查看每筆電文與事件紀錄。

## 環境變數

| 變數 | 預設 | 說明 |
| --- | --- | --- |
| `PORT` | `4173` | 開發模式 API＋官網連接埠（`npm run dev`） |
| `NODE_ENV` | `development` | 設為 `production` 啟用正式模式與安全 Cookie |
| `DATABASE_PATH` | `data/kingtanji.sqlite` | SQLite 檔案位置 |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | — | 首次啟動建立的管理員（密碼 ≥ 12 字元） |
| `API_PORT` | `4000` | 正式模式 API 連接埠 |
| `OFFICIAL_PORT` / `PLAYER_PORT` / `ADMIN_PORT` | `4173` / `5174` / `5175` | 各平台連接埠 |
| `CORS_ORIGINS` | 本機三個來源 | 允許攜帶 Cookie 的來源清單 |
| `COOKIE_DOMAIN` | 空 | 共用登入的父網域，例如 `.ktj888.com` |
| `COOKIE_SAMESITE` | `lax` | `lax` 或 `none`（跨網域需 `none` + HTTPS） |
| `PGA_BASE_URL` / `PGA_API_KEY` / `PGA_API_SECRET` | — | PGA 遊戲供應商 API 與簽章金鑰；未設定時前台只顯示站內展示遊戲 |
| `PGA_SITE_ID` | 空 | PGA 站台代號 |
| `PGA_CURRENCY` | `NTD` | 遊戲錢包幣別（供應商端代碼是 `NTD`，不是 `TWD`；只支援 TWD 的廠商會被目錄過濾掉） |
| `PGA_WALLET_MODE` | `SEAMLESS` | `SEAMLESS` 免轉錢包；其他值使用轉入／轉出模式 |
| `VITE_OFFICIAL_URL` / `VITE_PLAYER_URL` / `VITE_ADMIN_URL` | localhost 對應埠 | 平台之間的導流連結 |
| `LINE_CHANNEL_ID` / `LINE_CHANNEL_SECRET` | — | LINE Login Channel 的 ID 與 secret（secret 只在伺服器端） |
| `LINE_CALLBACK_URL` | 空 | LINE 回呼網址；留空時以請求網域自動組出 `/api/auth/line/callback` |
| `LINE_RETURN_ORIGINS` | 空 | 額允許的前台／官網來源（逗號分隔），用於 LINE 登入 `returnTo` 白名單 |
| `SMS_PROVIDER` | `mock` | `mock` 只寫 log；申請簡訊商後改 `mitake`（三竹）或 `every8d` |
| `SMS_ACCOUNT` / `SMS_PASSWORD` | — | 簡訊商帳號密碼（三竹 username/password、Every8D UID/PWD） |
| `SMS_SENDER` | 空 | 簡訊來源（Every8D 的 SB） |
| `SMS_API_URL` | 空 | 覆寫簡訊商端點 |
| `SMS_DEV_ECHO` | 空 | 設 `1` 時 API 直接回傳驗證碼（僅供測試） |
| `GASH_ENV` | `stage` | `stage` 走測試環境端點、`production` 走正式環境 |
| `GASH_MID` / `GASH_CID` | — | 商家代號／商家服務代碼（樂點核發） |
| `GASH_CUID` | `TWD` | 交易幣別代碼 |
| `GASH_PASSWORD` / `GASH_KEY` / `GASH_IV` | — | 交易密碼 `$p`、密鑰 1 `$k`、密鑰 2 `$v`（後兩者為 BASE64） |
| `GASH_DEFAULT_PAID` | `COPGAM05` | 請款用付款通路代碼（優先使用 GPS 回傳的 `PAID`） |
| `GASH_RETURN_URL` | 空 | 接收交易結果網址；留空以請求網域組 `/api/payment/gash/return` |
| `GASH_RETURN_REDIRECT` | 空 | 付款完成後導回的前台網址（正式站 `https://play.ktj888.com`） |
| `GASH_NOTIFY_URL` | 空 | 主動通知網址（需向樂點登記 URL 與 IP） |
| `GASH_RECONCILE_INTERVAL_MS` | `600000` | 批次對帳間隔（毫秒） |

### 點數匯率（不透過環境變數）

站內點數的換算比例一律由後台「系統設定 → 點數匯率」設定，存在資料庫 `settings` 表，改完立即生效、不需重啟：

| 設定鍵 | 預設 | 用途 |
| --- | --- | --- |
| `pointsPerCurrency` | `100` | 1 單位遊戲幣別（NTD）可換得的點數：進遊戲、轉入遊戲錢包、PGA 下注派彩換算 |
| `pointsPerTwd` | `100` | 1 TWD 可換得的點數：GASH 儲值頁顯示與建立訂單時的點數 |

- 兩個數字建議設成相同值，否則「儲值拿到的點數」與「進遊戲換回的錢」比例會不一致（例如 1:130 會讓 1 萬點只剩 76 元）。
- 舊的 `PGA_POINTS_PER_CURRENCY`／`GASH_POINTS_PER_TWD` 環境變數已停用，寫在 `.env` 不會生效。
- 已成立的訂單與既有會員點數不會回溯；調整前建議先公告。

## API 摘要

| 方法 | 路徑 | 說明 |
| --- | --- | --- |
| GET | `/api/health` | 健康檢查 |
| GET | `/api/site` | 前台公告、活動橫幅、分類 |
| GET | `/api/games` | 已上架遊戲（支援 `category`、`q`） |
| POST | `/api/games/:id/launch` | 會員啟動遊戲（需登入；未設定啟動網址回 409） |
| GET | `/api/game/catalog` | PGA 合作廠商與遊戲目錄（每小時自動同步） |
| GET | `/api/game/config` | 遊戲錢包模式、幣別與兌換比例 |
| POST | `/api/game/launch` | 以 `gameCode` 向 PGA 取得遊戲網址 |
| POST | `/api/payment/callback`、`/api/pga/wallet/*` | 金流與 PGA 錢包回調（簽章驗證、下注／派彩／沖銷） |
| GET/POST | `/api/game/wallet`、`/api/game/wallet/deposit`、`/withdraw` | 遊戲錢包餘額與轉入轉出（含對帳與退款） |
| POST | `/api/auth/register`、`/login`、`/logout` | 會員註冊／登入／登出 |
| PATCH | `/api/me` | 修改喱稱 |
| GET | `/api/auth/line`、`/api/auth/line/callback` | LINE Login 發起與回呼（建立／綁定會員並建立 session） |
| GET | `/api/auth/methods` | 目前可用的登入方式（`password`／`line`／`sms`） |
| POST | `/api/auth/sms/request`、`/api/auth/sms/verify` | 簡訊驗證碼申請與登入 |
| POST | `/api/me/phone/request`、`/api/me/phone/verify` | 會員中心自助綁定手機（送驗證碼 → 確認，成功後套用綁定獎勵） |
| DELETE | `/api/me/phone` | 會員自助解除手機綁定（VIP 不降級） |
| PATCH | `/api/admin/members/:id/phone` | 綁定／解除會員手機（綁定時同樣套用自動派點與升 VIP） |
| PATCH | `/api/admin/members/:id/vip` | 手動調整會員 VIP 等級（1～6，6 為 VVIP） |
| POST | `/api/admin/members/:id/bonus` | 直接派彩金（帳本 `admin_bonus`，需填原因） |
| PATCH | `/api/admin/members/:id/chat-mute` | 會員聊天禁言／解除禁言（`minutes` 0～43,200） |
| POST | `/api/admin/members/:id/phone-bonus/reset` | 重設手機綁定獎勵註記（可再領一次自動派點） |
| POST | `/api/auth/password` | 變更密碼 |
| GET | `/api/wallet`、`POST /api/wallet/test-topup` | 點數帳本與開發測試儲值 |
| GET | `/api/payment/gash/config` | GASH 儲值開關、幣別與兌換比例 |
| POST | `/api/payment/gash/orders` | 建立 GASH 儲值訂單（回傳 `checkoutUrl`） |
| GET | `/api/payment/gash/checkout/:orderId` | 產生 ERQC 電文並自動 POST 到 GPS `order.aspx` |
| POST | `/api/payment/gash/return`、`/notify` | GPS 交易結果回傳與主動通知（驗 ERPC 後入帳並請款） |
| GET | `/api/payment/gash/orders/:orderId` | 查詢自己的訂單狀態（必要時即時查單） |
| GET | `/api/referrals` | 我的推薦紀錄 |
| GET | `/api/admin/overview` | 營運總覽 |
| GET/POST/PATCH/DELETE | `/api/admin/games[/:id]` | 遊戲目錄管理（上架、編輯、刪除） |
| GET | `/api/admin/members`、`/:id` | 會員查詢與明細（含帳號狀態、禁言狀態） |
| PATCH | `/api/admin/members/:id` | 設定會員暱稱與帳號狀態（`active` 正常／`suspended` 停權／`closed` 關閉帳號） |
| POST | `/api/admin/members/:id/points` | 點數異動（寫入帳本與操作紀錄） |
| GET | `/api/chat/messages`、`POST /api/chat/messages` | 聊天頻道（讀取最新訊息／發言） |
| GET/POST/PATCH/DELETE | `/api/admin/deposit-bonus[/:id]` | 儲值彩金規則管理（含最近發放紀錄） |
| GET | `/api/admin/chat/messages`、`DELETE /api/admin/chat/messages/:id` | 聊天訊息列表與軟刪除 |
| POST | `/api/admin/chat/broadcast` | 立即發送官方廣播 |
| GET/POST/PATCH/DELETE | `/api/admin/chat/broadcasts[/:id]` | 自動廣播規則管理 |
| GET/POST/PATCH/DELETE | `/api/admin/banners[/:id]` | 活動公告管理 |
| GET | `/api/admin/referrals`、`/api/admin/audit-logs` | 推薦紀錄、操作紀錄 |
| GET/PATCH | `/api/admin/settings` | 前台公告、維護模式、手機綁定獎勵、VIP 自動升級門檻、點數匯率、聊天頻道開關 |
| GET/POST | `/api/admin/staff` | 工作人員帳號 |
| POST | `/api/admin/games/sync` | 手動同步 PGA 遊戲目錄 |
| GET | `/api/admin/payment-callbacks` | 檢視金流與 PGA 回調原始內容 |
| GET | `/api/admin/gash/orders`、`/:orderId` | GASH 儲值訂單列表與電文／事件明細 |
| POST | `/api/admin/gash/orders/:orderId/query`、`/settle` | 手動查單（checkorder）與補請款（settle） |
| POST | `/api/admin/gash/reconcile` | 立即執行一次批次對帳 |

## 目前邊界

- 遊戲目錄可管理並控制上架；另有 PGA 合作廠商遊戲（`PGA_*` 設定後啟用），未設定時前台僅顯示站內展示遊戲。
- PGA 錢包回調會驗簽、記帳並支援重放與沖銷；金流回調目前只原樣保存內容，待取得對方規格後補上驗簽與入帳。
- 儲值只有開發環境的測試點數，不會收款；正式環境需串接第三方金流。
- 推薦關係會記錄，但獎勵規則與點數尚未設定。
- 點數為不可兌現／轉讓的遊戲點數；點數異動與管理操作都會寫入資料庫紀錄。
- 後台沒有角色分級（所有管理員權限相同），上線前建議加入權限分級與雙因素驗證。
- 三個平台共用同一份 `public/assets`（約 94MB），正式環境建議改放到 CDN／物件儲存。

更多設計說明請見 [`docs/architecture.md`](docs/architecture.md) 與 [`docs/project-progress.md`](docs/project-progress.md)。

### 架構說明網頁

官網提供線上版架構說明（不需登入）：<https://ktj.ktj888.com/architecture>

- 每次請求即時讀取 `docs/architecture.md`，套上 `server/architecture.html` 版型後回傳；文件更新後免重新建置。
- 標題自動產生側邊目錄，Mermaid 圖表由瀏覽器以 CDN（marked／mermaid）渲染，支援列印。
- 開發環境：<http://localhost:4173/architecture>（程式在 `server/architecture.js`，掛在官網服務、前台與後台不提供）。
- 頁面右上角有「下載專案 zip」捷徑，指向公開 repo 的封存檔：<https://github.com/elvistugemini-netizen/jintanji/archive/refs/heads/main.zip>（任何人免登入，約 97MB，含 `public/assets`）。
