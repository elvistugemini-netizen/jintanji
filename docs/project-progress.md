# 專案進度

## 2026-12-23：線上版架構說明頁（`/architecture`）

讓外部人員不需下載 Markdown 也能線上閱讀三平台架構。

### 完成項目

- `server/architecture.js`：新增 `architecturePage` middleware，每次請求即時讀取 `docs/architecture.md`，注入 `server/architecture.html` 版型後回傳 HTML（`Cache-Control: no-cache`）。
- `server/architecture.html`：閱讀版型（固定頂列、側邊目錄、表格與程式碼樣式、列印樣式）；由瀏覽器載入 marked（Markdown → HTML）與 mermaid（圖表渲染），CDN 失敗時退回原始 Markdown，並自動以 `h2`／`h3` 產生目錄與捲動高亮。
- `server/index.js`：官網服務（開發與正式環境）掛上 `/architecture`，前台與後台不提供。
- 文件：README、本文件。

### 驗證紀錄

- 暫存 Express 測試：`GET /architecture` 回 200 `text/html; charset=utf-8`（約 23KB），已注入文件內容。
- 瀏覽器驗證（`http://localhost:4173/architecture`）：目錄 17 項、8 張 Mermaid 圖全部渲染、7 個表格正常；CDN 的 marked 與 mermaid 檔案皆回 200。

### 公開 zip 下載（2026-12-24）

- GitHub repo `elvistugemini-netizen/jintanji` 由 private 改為 **public**，archive 連結免登入即可下載（`https://github.com/elvistugemini-netizen/jintanji/archive/refs/heads/main.zip`，約 97MB，含 `public/assets`）。
- `server/architecture.html` 頂列新增「下載專案 zip」按鈕。
- 未登入 `curl -L` 驗證：200 OK，檔頭為 `PK`（ZIP）。
- 公開注意：歷史紀錄含 GASH 商戶代碼 `M1001204`／`C012040002678` 與商戶名，但 **沒有任何金鑰或密碼**（`.env` 未被追蹤）。
- 自動改回 private：`.github/workflows/relock-repo.yml`（cron `0 17 24 12 *`，即台北時間 2026-12-25 01:00）呼叫 `PATCH /repos/... {"private":true}`，token 存於 repo secret `REPO_ADMIN_TOKEN`；也可在 Actions 頁手動 `workflow_dispatch`。
  - 副作用：GitHub 的 cron 無年份欄位，此 workflow 每年 12/24 都會再跑一次；不再需要時請刪除該 workflow 與 secret。

## 2026-12-18：VIP 自動升級、儲值送彩金、會員列表設定與聊天頻道

依客戶需求新增四項後台能力與前台聊天室（正式站同步上線）：

### 完成項目

- **資料庫（`server/database.js`）**
  - `users` 新增 `account_status`（active／suspended／closed）、`chat_muted_until`、`chat_mute_reason`；舊 `is_active=0` 自動補為 `suspended`。
  - 新增資料表：`deposit_bonus_rules`、`deposit_bonus_claims`（`UNIQUE(rule_id, order_id)`）、`chat_messages`（軟刪除）、`chat_broadcasts`。
  - 設定預設值：`vipAutoUpgradeEnabled`、`vipFirstDepositLevel`（3）、`vipDepositThresholds`（VIP3 1,000 ／VIP4 5,000 ／VIP5 10,000 ／VVIP 20,000 TWD）、`vipBetThresholds`（500 萬／2,000 萬／5,000 萬／8,000 萬點）、`chatEnabled`。
- **VIP 自動升級（`server/api.js`）**
  - `applyVipAutoUpgrade()`：以當月 GASH 已入帳金額（累積儲值）與當月 `game_bet` 扣點（累積押注）比對後台門檻，另含首儲保底等級；只升不降。
  - 觸發點：GASH 入帳交易（先更新訂單狀態再計算）與 PGA 下注交易完成後。
  - `PATCH /api/admin/settings` 接受四個 VIP 設定（含門檻陣列驗證）。
- **儲值送彩金**
  - `applyDepositBonus()`：GASH 儲值成功入帳時依啟用規則（first／each、percent／fixed、上限）自動發點，寫入帳本 `deposit_bonus`；發放紀錄寫入 `deposit_bonus_claims`。
  - 後台 API：`GET/POST/PATCH/DELETE /api/admin/deposit-bonus[/:id]`，回傳規則與最近 50 筆發放紀錄。
- **會員管理（後台列表直接設定）**
  - `PATCH /api/admin/members/:id` 支援 `displayName`、`status`（active／suspended／closed，仍兼容舊 `isActive`）；停權／關閉立即刪除 session，登入回傳對應訊息（停權／已關閉）。
  - `POST /api/admin/members/:id/bonus`：直接派彩金（帳本 `admin_bonus`）。
  - 會員列表／明細回傳 `accountStatus`、`chatMuted`、`chatMutedUntil`；後台列表可下拉改 VIP／狀態與按「派彩金」。
- **聊天頻道**
  - 前台：`GET/POST /api/chat/messages`（最新 60 則、每會員 3 秒冷卻、被禁言回 403）；前台新增「聊天頻道」分頁（5 秒輪詢、官方廣播樣式、禁言提示）。
  - 後台：`GET /api/admin/chat/messages`、`DELETE /api/admin/chat/messages/:id`（軟刪除）、`PATCH /api/admin/members/:id/chat-mute`（0～43,200 分鐘）、`POST /api/admin/chat/broadcast`、`GET/POST/PATCH/DELETE /api/admin/chat/broadcasts[/:id]`（到期由前台讀取訊息時自動發送）。
  - 後台「系統設定 → 聊天頻道」可整體開關（`chatEnabled`），`/api/site` 同步回傳。
- **後台 UI（`apps/admin/src/App.jsx`）**：新增「儲值彩金」、「聊天管理」頁；「系統設定」新增 VIP 制度與聊天頻道卡；會員列表內嵌 VIP／狀態選單與派彩金對話框。
- **前台 UI（`apps/player/src/App.jsx`）**：新增聊天頻道分頁、行動版選單改 5 欄。
- **文件**：README、`docs/architecture.md`（新增第 14～16 節）、本文件。

### 驗證紀錄

- `npm run lint`：0 error（僅既有 React 警告）。
- `npm run build`：官網、前台、後台皆建置成功。
- API 煙霧測試（暫存 DB＋模擬 GASH ERPC 電文）：首次儲值 150 元 → 入帳 15,000 點＋彩金 1,500 點＋升 VIP3；第二筆不重複發彩金；模擬當月押注 2,000 萬點後升 VIP4；後台派彩金 +500（帳本 `admin_bonus`）；停權／關閉登入被拒、關閉帳號回「已關閉」；聊天發言／冷卻 429／官方廣播／自動廣播到期發送／刪除訊息隱藏／禁言與解禁／頻道關閉；VIP 門檻設定與錯誤格式驗證；稽核紀錄。

## 2026-12-03（下午）：修正 bole 遊戲開不了局（TWD2 金額倍率）

現象：儲值頁已改為 1 TWD = 100 點，但點 bole 遊戲會跳出「金額不能少於 1000 TWD2」的錯誤；玩家 9,675 點（= 96.75 元）進不去。

### 原因

- 直接讀 bole 的 `clientApi/getPlayerInfo` 回應：
  `{"gold":0.0967,"currency":"TWD2","currencyRate":1000}`。
- bole 在 PGA 端的計價幣別是 `TWD2`（1 TWD = 1000 單位），而 PGA 的錢包回調只帶 `currency: NTD` 與 `gameCode`，金額是「純透傳」不做換算。
- 我們回 `96.75`，bole 當成 `0.0967`（=96.75÷1000），低於最低金額 `1000 TWD2`（=1 元）→ 開局失敗。這個問題與 1:100 的費率無關，是幣別單位少了 1000 倍。

### 完成項目

- `server/pga.js`：新增 `pgaAmountScale(gameCode)`，`bole_*` → `1000`，其餘廠商 → `1`。
- `server/api.js`
  - `/api/pga/wallet/balance`：回傳前乘上倍率（bole 回 `96750.00`）。
  - `/api/pga/wallet/transaction`：`debit`／`credit` 先除以倍率再換算點數，存檔與回覆的 `balance` 都用廠商單位。
  - `/api/pga/wallet/rollback`：餘額同樣轉成廠商單位。
- 文件：`docs/architecture.md` 第 7 節補上倍率說明。

### 驗證紀錄

- 以簽章模擬 PGA 回調：bole 餘額回 `96750.00`、其他廠商回 `96.75`。
- 模擬下注 `800`（TWD2，=0.8 元）→ 扣 80 點（9,675 → 9,595），回 `balance: 95950.00`；沖銷後回到 9,675 點／`96750.00`。
- 實際開局：`bole_7UP7DOWN` 可進入大廳，畫面餘額顯示 `96,750`（= 96.75 元，房間准入 1K–100K = 1–100 元）；`bole_7PK` 顯示「即將開放，敬請期待」為該遊戲尚未開放，與金額無關。

## 2026-12-03：點數匯率改由後台設定（不再用 `.env`）

現象：LINE 群反映「一萬點進遊戲變 76 塊」、錢包「點數儲值」顯示 1 TWD = 1 點（應為 1:100）。原因不是程式壞掉，而是兩個費率只能靠 `.env` 設定（`PGA_POINTS_PER_CURRENCY=130`、`GASH_POINTS_PER_TWD` 未設 → 預設 1），且改完必須重啟服務，營運無法自行調整。

### 完成項目

- 新增 `server/settings.js`：`getSetting`／`getSettingInt`／`setSettings`，統一讀寫 `settings` 表。
- 資料庫（`server/database.js`）
  - 新增設定預設值 `pointsPerCurrency`（`100`）、`pointsPerTwd`（`100`）：換算比例改成 1:100，一萬點進遊戲就是 100 元。
  - `INSERT OR IGNORE` 只補缺的鍵，不會覆蓋後台已調整過的費率。
  - 原 `PGA_POINTS_PER_CURRENCY`／`GASH_POINTS_PER_TWD` 環境變數停用（避免同一件事兩個設定來源）。
- 費率改為每次請求讀資料庫，改完立即生效（不需重啟）
  - `server/pga.js`：新增 `getPointsPerCurrency()`；`pointsToAmount`／`amountToPoints`／`isPgaConfigured` 改用資料庫值。
  - `server/gash.js`：新增 `getPointsPerTwd()`；`amountToGashPoints`／`isGashConfigured` 改用資料庫值。
- `server/api.js`
  - `/api/game/config`、`/api/payment/gash/config`、`/api/admin/gash/orders` 回傳即時費率。
  - `PATCH /api/admin/settings` 接受 `pointsPerCurrency`／`pointsPerTwd`（1～100,000 整數），寫入 `settings.update` 稽核；改用 `setSettings()` 統一 upsert。
- 後台 `apps/admin/src/App.jsx`
  - 「系統設定」新增「點數匯率」卡：遊戲換算（1 NTD = ? 點）、儲值換算（1 TWD = ? 點），含即時試算（儲值 1,000 元可得幾點、該點數進遊戲值多少 NTD）。
- 文件：README（新增「點數匯率」說明、移除兩個環境變數）、`.env.example`（標示已停用）、`docs/architecture.md`（第 6、13 節）同步更新。

### 驗證紀錄

- `npm run build`：官網、前台、後台皆建置成功。
- API 煙霧測試：`PATCH /api/admin/settings { pointsPerTwd: 100 }` → `GET /api/payment/gash/config` 回 `pointsPerTwd: 100`；`{ pointsPerCurrency: 100 }` → `GET /api/game/config` 回 `pointsPerCurrency: 100`（不需重啟）。
- 驗證後把測試資料庫刪除，正式資料未受影響。

### 上線待辦

1. 部署後確認後台「系統設定 → 點數匯率」為 `100`／`100`（預設值即為 1:100，若結算比例不同再調整）。
2. 既有會員點數與已成立訂單不會回溯，若需調整需另行公告或人工補點。

## 2026-12-01：修正廠商遊戲「點不進去」——PGA 幣別改為 NTD

現象：前台點廠商遊戲卡後開不了局（LINE 群反映「遊戲都點不進去」）；供應商窗口同時告知「開局要用 NTD 貨幣，不用重新對接」。

### 原因

- 正式站 `.env` 為 `PGA_CURRENCY=TWD`，但供應商端幣別代碼是 `NTD`。
- 11 家廠商中有 8 家（bole、galaxsys、hacksawasia、peterandsons、shadylady、slotmill、wow、yggdrasil）只支援 `NTD`。
- 用 `TWD` 呼叫 `/launch` 會回 `CURRENCY_NOT_SUPPORTED`（`currency TWD is not enabled for this game's provider`），前台只跳出英文錯誤碼，看起來就像「點了沒反應」。

### 完成項目

- `server/pga.js`
  - `pgaConfig.currency` 預設值改為 `NTD`（並 `trim().toUpperCase()`）。
  - 新增 `supportsCurrency()`：`currencies` 未回傳時視為支援，避免目錄被清空。
- `server/api.js`
  - 遊戲目錄同步（`syncGameCatalog`）只寫入支援站台幣別的廠商與遊戲。
  - `GET /api/game/catalog` 讀取時再過濾一次（清掉改設定前已寫入 DB 的 TWD-only 遊戲）。
- 前台 `apps/player/src/App.jsx`
  - 開局失敗時以中文說明（`launchErrorMessage`）：`CURRENCY_NOT_SUPPORTED`、`GAME_NOT_FOUND`、維護中、帳號受限等。
  - 錢包幣別預設文字改為 `NTD`。
- 文件：`.env.example` 補上 `PGA_*` 範例（`PGA_CURRENCY=NTD`）、README 參數表、`docs/architecture.md` 第 7 節幣別說明。
- 正式站：`.env` 改 `PGA_CURRENCY=NTD` 並重啟 `ktj`。

### 驗證紀錄

- 供應商 API 直測：`galaxsys` 遊戲 `TWD → CURRENCY_NOT_SUPPORTED`、`NTD → OK（回 gameUrl）`；`atg` 兩種幣別皆 OK。
- 正式站 `/api/game/launch` 改設定後回傳 `launchType: url` 與 `gameUrl`。

## 2026-11-27：後台設定「VIP 等級」與「手機綁定自動派點」

需求：VIP 等級與派點規則都要能在後台設定並連動前台（「綁定手機 → 升 V2」「綁定送 1 萬點，綁定完自動派點」，全部由後台設定到 play）。

### 完成項目

- 資料庫（`server/database.js`）
  - `users.vip_level`（預設 `1`）與 `users.phone_bonus_claimed_at`（綁定獎勵派點時間，每人只發一次）。
  - 新增設定預設值：`phoneBindBonusEnabled='1'`、`phoneBindBonusPoints='10000'`、`phoneBindVipLevel='2'`。
- 後端（`server/api.js`）
  - 新增 `grantPhoneBindRewards()`：同一交易內完成派點（寫入 `wallet_ledger`，`entry_type='phone_bind_bonus'`）與升 VIP；VIP 只升不降、派點每帳號只發一次。
  - 觸發點：`POST /api/me/phone/verify`（前台自助綁定）與 `PATCH /api/admin/members/:id/phone`（客服綁定）皆會套用，回應附 `reward`（`pointsAwarded`、`bonusGranted`、`vipLevel`、`vipLabel`、`vipUpgraded`）。
  - `toPublicUser()` 新增 `vipLevel`、`vipLabel`（1～5 為 `VIPn`、6 為 `VVIP`）；`GET /api/site` 新增 `settings.phoneBind`。
  - 後台會員列表／明細新增 `vipLevel`、`vipLabel`、`phoneBindRewarded`、`phoneBindRewardedAt`。
  - 新增 `PATCH /api/admin/members/:id/vip`（手動設定 1～6）與 `POST /api/admin/members/:id/phone-bonus/reset`（重設獎勵註記，可再領一次）。
  - `PATCH /api/admin/settings` 接受 `phoneBindBonusEnabled`／`phoneBindBonusPoints`／`phoneBindVipLevel`（含範圍驗證）。
  - 稽核紀錄會帶上派點與升等結果（`member.self_bind_phone`、`member.bind_phone`、`member.vip_level`、`member.phone_bonus_reset`）。
- 後台（`apps/admin/src/App.jsx`）
  - 「系統設定」新增「手機綁定獎勵」卡：自動派點開關、贈點數量、綁定後 VIP 等級（`0` 不升級）。
  - 會員管理：列表新增 VIP 欄位；明細新增 VIP 等級與獎勵發放狀態、VIP 手動調整表單、重設綁定獎勵按鈕；綁定手機成功的提示會顯示「自動派點 +N 點、升級 VIPn」。
- 前台（`apps/player/src/App.jsx`）
  - 會員中心 VIP 卡改顯示實際等級（`user.vipLabel`），文案依 `/api/site` 的 `settings.phoneBind` 動態顯示「綁定後自動贈 N 點、升 VIPn」。
  - 會員資料新增「VIP 等級」欄位；手機綁定卡提示同步設定內容；綁定完成提示「獲得 N 點／升級 VIPn」。
- 文件：README（手機綁定獎勵章節、API 清單）、`docs/architecture.md`（第 12 節：手機綁定獎勵與 VIP 等級）。

### 驗證紀錄（本機，`SMS_PROVIDER=mock`、獨立測試資料庫）

- 新會員 `vipLevel=1`、0 點；`GET /api/site` → `phoneBind: { bonusEnabled: true, bonusPoints: 10000, vipLevel: 2 }`
- 自助綁定成功 → `points=10000`、`vipLevel=2`，`reward.bonusGranted/vipUpgraded=true`
- 解除綁定 → 仍為 VIP2（不降級）；重複綁定不再派點
- 後台改設定為 5000 點／VIP3 → 客服綁定時已領過點數者不再派點，但等級由 VIP2 升到 VIP3
- 後台重設獎勵後客服再綁 → 派 5000 點（合計 15000），已是 VIP3 不重複升級
- 後台手動設 VVIP 成功；`vipLevel=0`、贈點負數、VIP 等級 9 皆回 400
- 關閉 `phoneBindBonusEnabled` 後 `/api/site` 回 `bonusEnabled:false`
- 既有本機資料庫啟動後自動補上 `vip_level`、`phone_bonus_claimed_at` 與三個設定鍵
- `npm run lint` 0 error、`npm run build` 三平台成功

### 待辦

1. 到正式站後台「系統設定 → 手機綁定獎勵」確認贈點數與 VIP 等級（預設 10000 點／VIP2）。
2. 以一個測試會員實際走一次綁定，確認前台提示「獲得 10,000 點／升級 VIP2」與點數帳本紀錄。
3. 既有會員目前都是 `vip_level=1`；若需要依活動回溯調整，可用 `PATCH /api/admin/members/:id/vip` 或重設獎勵後重新綁定。

### 部署紀錄（2026-11-27 13:51）

- 備份：`/data/backups/ktj-vipphone-20261127-135106.tar.gz`（程式）、`/data/backups/kingtanji-+20261127-135105+.sqlite`（資料庫，Node 22 `db.backup()`）
- rsync：`server/`、`apps/admin/src/`、`apps/player/src/`、`docs/`、`README.md`
- 建置：`PATH=/usr/local/lib/node22/bin:$PATH VITE_PLAYER_URL=... npm run build` → `systemctl restart ktj`（active）
- 驗證：
  - `play.ktj888.com/api/site` → `settings.phoneBind: { bonusEnabled: true, bonusPoints: 10000, vipLevel: 2 }`
  - `admin.ktj888.com`、`play.ktj888.com` 首頁皆 200；admin bundle 含「手機綁定獎勵」字樣
  - 啟動時自動 migration：`users` 已補 `vip_level`、`phone_bonus_claimed_at`，`settings` 已寫入三個 phoneBind 預設鍵

## 2026-11-27：GASH 正式環境金鑰設定完成（儲值已啟用）

樂點提供正式環境交易金鑰後，已寫入正式站 `.env` 並重啟，前台線上儲值正式啟用。

### 完成項目

- 新增工具 `scripts/set-gash-keys.mjs`：互動輸入 `$p`／`$k`／`$v`，驗證 3DES 金鑰長度（key 24 bytes、IV 8 bytes）、印出測試 ERQC、自動備份 `.env`；支援 `--check`（只檢查）與 `--from-env`（從環境變數寫入）。
- 正式站 `.env`：`GASH_PASSWORD`／`GASH_KEY`／`GASH_IV` 已設定，原檔備份為 `.env.bak.*`。

### 驗證紀錄

- `node scripts/set-gash-keys.mjs --check` → 金鑰格式可用，測試 ERQC `g0OYNf876jg2bhc42e1LKQsvQOI=`
- `https://play.ktj888.com/api/payment/gash/config` → `{"configured":true,"environment":"production","currency":"TWD","pointsPerTwd":1}`
- 從正式機以正式金鑰對 `https://api.eg.gashplus.com/CP_Module/order.aspx` 送出一筆 30 元驗證單：GPS 回應 302 到 `/GPSv2/Confirmation`，確認頁顯示「確認訂單資訊 TWD 30 / 訂單編號 GP26112720056812」及信用卡、Google Pay、Apple Pay 等正式通路 → 金鑰與 ERQC 已被正式環境接受。
  - 此驗證單僅建立未付款訂單（COID 前綴 `KTJVERIFY`），不會扣款。

### 待辦

1. 以真實會員跑第一筆正式儲值（信用卡／超商／LINE Pay 等），確認 RETURN_URL 入帳與自動請款，驗證後 3 日內向 `b2bcs@gashpoint.com` 申請調退。
2. 超商即時儲／錢包扣點會導向風控 OTP 頁，回覆樂點的 Base64 表單需附「風控驗證頁」截圖。
3. 正式站 `.env` 內已存放金鑰，建議確認檔案權限為 `600` 且不進版控（`.env` 已在 `.gitignore`）。

## 2026-11-27：前台會員中心新增「手機綁定」

需求：`play.ktj888.com` 的會員資料編輯要多一個綁定手機功能（原本只能由後台綁定）。

### 完成項目

- 後端（`server/api.js`）
  - `POST /api/me/phone/request`：驗證門號格式、檢查是否已被其他會員使用、60 秒冷卻與每小時 5 封上限，寫入 `sms_codes`（`purpose='bind'`）後發送簡訊。
  - `POST /api/me/phone/verify`：比對驗證碼（錯 5 次失效）、再次檢查門號未被佔用，交易內寫入 `users.phone` 與消耗驗證碼，並寫入稽核 `member.self_bind_phone`。
  - `DELETE /api/me/phone`：解除綁定，寫入稽核 `member.self_unbind_phone`。
  - 登入用驗證碼改為只讀寫 `purpose='login'`，與綁定用驗證碼完全區隔，避免互相消耗。
- 前台（`apps/player/src/App.jsx`、`player.css`）
  - 會員中心新增「手機綁定」卡：輸入手機 → 發送驗證碼（60 秒倒數）→ 輸入 6 位數 → 完成綁定；已綁定時顯示遮罩門號與「解除綁定」（需二次確認）。
  - 會員資料新增「登入用手機」欄位，綁定狀態即時同步（`onUserChange`）。
- 文件：README 的簡訊登入章節與 API 摘要補上自助綁定。

### 驗證紀錄（本機，`SMS_PROVIDER=mock`）

- 未登入呼叫 `POST /api/me/phone/request` → `401`
- 錯誤驗證碼 → `401`，累計嘗試次數；正確驗證碼 → `200`，`phoneBound: true`、`phoneMasked: 0912***678`
- 同一門號由第二個會員申請 → `409`「此手機號碼已綁定其他會員。」
- 解除綁定 → `phoneBound: false`；之後以該門號申請登入簡訊 → `404`（未綁定）
- 瀏覽器：會員中心「手機綁定」卡完成綁定 → 顯示 `0922***444`、「登入用手機」同步更新、顯示「解除綁定」
- `npm run lint` 0 error、`npm run build` 三平台成功

### 待辦

1. 正式站簡訊商為 mitake，綁定時會實際發送簡訊（每小時 5 封上限）。
2. 若要做「綁定升 VIP2」自動判定，需先定義 VIP 等級規則（目前文案提及但未實作等級計算）。

### 部署紀錄（2026-11-27 11:13）

- 備份：`/data/backups/ktj-phonebind-20261127-111314.tar.gz`、`/data/backups/kingtanji-20261127-111314.sqlite`
- rsync：`server/`、`apps/player/src/`、`docs/`、`README.md` → Node 22 建置 → `systemctl restart ktj`
- 驗證：`play.ktj888.com` 首頁 bundle 含「手機綁定」；`POST /api/me/phone/request`、`/verify` 未登入皆 401；三站首頁皆 200

## 2026-11-26：前台（play）登入頁新增「使用 LINE 登入」

需求：官網已有 LINE Login，前台 `play.ktj888.com` 的登入卡片也要能直接用 LINE 登入（原本只有帳密與手機）。

### 完成項目

- 後端（`server/api.js`）
  - `GET /api/auth/line` 新增 `returnTo` 參數：導回網址寫入 HttpOnly Cookie `ktj_line_return`（10 分鐘），回呼時不信任 query。
  - 白名單來源：`CORS_ORIGINS`、`LINE_RETURN_ORIGINS`、`VITE_PLAYER_URL`／`VITE_OFFICIAL_URL`／`VITE_ADMIN_URL`；不符者忽略（避免 open redirect）。
  - 回呼成功／失敗都改以 `lineRedirect()` 導回指定網站並帶 `?line=ok|reason`；未帶 `returnTo` 時行為與原本相同（導回官網 `/`）。
- 前台（`apps/player/src/App.jsx`、`player.css`）
  - 登入卡新增「使用 LINE 登入」綠色按鈕與「或使用電子郵件」分隔線（未設定 Channel 時自動隱藏，由 `/api/auth/methods` 的 `line` 決定）。
  - 導向 `/api/auth/line?returnTo=<目前前台網址>`；回呼後讀取 `?line=` 顯示提示、刷新登入狀態並清除網址參數。
- 設定／文件：`.env.example` 新增 `LINE_RETURN_ORIGINS`；README 補充前台 LINE 登入與 callback 說明。

### 驗證紀錄（本機，測試 Channel ID／secret）

- `GET /api/auth/line?returnTo=http://localhost:5174/` → 302 到 LINE，並寫入 `ktj_line_state` 與 `ktj_line_return=http%3A%2F%2Flocalhost%3A5174%2F`
- `returnTo=https://evil.example/` → 不寫入導回 Cookie（白名單生效）
- 回呼 state 不符：有導回 Cookie → `http://localhost:5174/?line=state`；無導回 Cookie → `/?line=state`（官網行為不變）
- `npm run lint` 0 error、`npm run build` 三平台成功

### 待辦

1. 本機要從前台測試 LINE 登入，需在 LINE Developers → Callback URL 追加 `http://localhost:5174/api/auth/line/callback`（正式站不需新增）。
2. 正式站部署後確認 `.env` 的 `CORS_ORIGINS` 含 `https://play.ktj888.com`，否則前台 `returnTo` 會被白名單擋掉（仍會導回官網）。

### 部署紀錄（2026-11-26 18:22，含 GASH 功能）

- 備份：`/data/backups/ktj-gash-line-20261126-182152.tar.gz`（程式）、`/data/backups/kingtanji-20261126-182157.sqlite`（資料庫，用 Node 22 執行 `db.backup()`）
  - 注意：系統預設 `node` 是 v20，`better-sqlite3` 會 segfault，必須用 `/usr/local/lib/node22/bin/node`。
- rsync：`server/`、`src/`、`apps/player/src/`、`apps/admin/src/`、`packages/`、`docs/`、`README.md`、`.env.example`
- `.env`（伺服器）：新增 `GASH_*`（正式環境商戶 `M1001204`／`C012040002678`，金鑰空白）與 `LINE_RETURN_ORIGINS`；原檔備份為 `.env.bak.20261126-1822xx`
- 建置：`PATH=/usr/local/lib/node22/bin:$PATH VITE_PLAYER_URL=... npm run build` → `systemctl restart ktj`
- 驗證：
  - `play.ktj888.com/api/auth/methods` → `{"password":true,"line":true,"sms":true}`
  - `play.ktj888.com/api/auth/line?returnTo=https://play.ktj888.com/` → 302 到 LINE，`redirect_uri=https://ktj.ktj888.com/api/auth/line/callback`，Cookie `Domain=.ktj888.com; Secure`
  - 回呼（帶 `ktj_line_return`）→ 302 `https://play.ktj888.com/?line=state`
  - `play.ktj888.com/api/payment/gash/config` → `{"configured":false,"environment":"production"}`（金鑰未填）
  - 三站首頁、`/privacy`、`/terms` 皆 200；`/api/admin/gash/orders`、`POST /api/payment/gash/orders` 未登入皆 401
  - 資料庫已建立 `gash_orders`、`gash_events`

## 2026-11-26：取得 GASH 正式環境商戶資料並切換設定

樂點提供正式環境資料：商家 `力新網通商行(TW)_金探吉online`、MID `M1001204`、CID `C012040002678`，共開通 17 個付款通路（信用卡／WEB ATM／虛擬帳號／銀聯／Apple Pay／Google Pay／超商即時儲／GASH 點數／錢包扣點／LINE Pay／橘子支／電信帳單）。

### 完成項目

- 設定：`.env` 目前維持 **測試環境**（`GASH_ENV=stage`、`GASH_MID=M1001452`、`GASH_CID=C014520004326`），正式環境參數（`production`／`M1001204`／`C012040002678`）以註解保留並記於 `.env.example`。
- `server/gash.js`：新增 `gashPaidLabels`（17 個 PAID 中文名稱）、`gashRiskControlPaids`（預設啟用風控的通路：`COP7EP01`／`COPFMP01`／`COPHLP01`／`COPOKP01`／`COPGAM09`）與 `gashPaidLabel()`。
- `server/api.js`：訂單回傳新增 `paidName`，後台可直接看到通路名稱。
- 後台「GASH 儲值」：表格新增「付款通路」欄，明細顯示通路、GPS 交易編號與請款狀態。
- 文件：README 補上「環境與商戶參數」、「正式環境付款通路（PAID）」與風控說明。

### 待辦

1. 將「（商戶名）–正式環境設定資訊.xlsx」內的交易密碼 `$p`、密鑰 1 `$k`、密鑰 2 `$v` 填入伺服器 `.env`（`GASH_PASSWORD`／`GASH_KEY`／`GASH_IV`）後重啟 `ktj.service`。
   - 已在伺服器備妥工具：`node scripts/set-gash-keys.mjs`（互動輸入、自動備份 `.env`、驗證 3DES 金鑰長度）或 `--check` 只檢查；搭配 `--from-env` 可從環境變數寫入。
2. 正式站 `.env`：`GASH_ENV=production`、`GASH_MID=M1001204`、`GASH_CID=C012040002678`、`GASH_RETURN_URL=https://play.ktj888.com/api/payment/gash/return`、`GASH_RETURN_REDIRECT=https://play.ktj888.com`。
3. 正式環境驗證會實際扣款，驗證完成後 3 日內須提供交易單號與金額給 `b2bcs@gashpoint.com` 申請調退。
4. 超商即時儲（`COP7EP01`／`COPFMP01`／`COPHLP01`／`COPOKP01`）與錢包扣點（`COPGAM09`）預設啟用風控；若交易被導向 OTP 頁，回覆樂點的 Base64 表單需附「風控驗證頁」截圖。

## 2026-11-26：新增 GASH POINT 線上儲值（GPS 金流介接）

需求：前台錢包的點數儲值要接第三方金流，改用力新網通／樂點的 GASH POINT 線上金流（測試環境商戶：`M1001452`／`C014520004326`，PAID `COPGAM05`、CUID `TWD`）。

### 完成項目

- 後端
  - `server/gash.js`（新）：GPS 介接模組－ERQC／ERPC 壓碼（3DES-CBC + SHA1 + BASE64）、交易／請款／查單電文建構與 SOAP 呼叫、電文解析與 ERPC 驗證。
  - `server/api.js`
    - `POST /api/payment/gash/orders`：建立訂單（`gash_orders`，狀態 `PENDING`），回傳 `checkoutUrl`。
    - `GET /api/payment/gash/checkout/:orderId`：產生 ERQC 與 BASE64(XML)，以自動送出的表單 POST 到 `order.aspx`（`ORDER_TYPE=E`、必帶 `USER_ACCTID`）。
    - `POST /api/payment/gash/return`：接收 GPS 回傳電文，驗證 ERPC／CID／CUID／AMOUNT 後入帳（重複回傳不重複給點），成功後自動呼叫請款。
    - `POST /api/payment/gash/notify` 與 `/api/payment/callback`：主動通知，固定回覆 `@RRN|S`（原本的原樣保存行為保留）。
    - `GET /api/payment/gash/orders/:orderId`、`GET /api/payment/gash/config`：前台查單與儲值開關。
    - 每 10 分鐘批次對帳：查 3 分鐘前～2 小時內的 `PENDING` 訂單，並重送未完成的請款。
    - 後台：`GET /api/admin/gash/orders`、`/:orderId`、`POST .../query`、`POST .../settle`、`POST /api/admin/gash/reconcile`。
- 資料庫
  - `gash_orders`（`order_id`、金額、點數、`PAY_STATUS`、`RRN`、ERPC 驗證、請款狀態、電文）
  - `gash_events`（CREATE／REDIRECT／RETURN／NOTIFY／QUERY／SETTLE 事件與電文）
- 前台（`apps/player/src/App.jsx`）
  - 錢包「點數儲值」改為 GASH 方案（NT$100～5,000），顯示 1 TWD = N 點與「查詢交易結果」。
  - 付款導回後讀取 `?gash=ok|fail&order=COID` 提示結果並即時刷新點數，網址參數自動清除。
  - 未設定金鑰時（`configured:false`）沿用開發環境測試儲值。
- 後台（`apps/admin/src/App.jsx`）
  - 新增「GASH 儲值」頁：訂單列表、狀態、`RCODE`、`RRN`、請款狀態、明細（事件時間軸＋電文）、查單／請款／立即對帳。
- 設定：`.env`／`.env.example` 新增 `GASH_ENV`、`GASH_MID`、`GASH_CID`、`GASH_CUID`、`GASH_PASSWORD`、`GASH_KEY`、`GASH_IV`、`GASH_DEFAULT_PAID`、`GASH_POINTS_PER_TWD`、`GASH_RETURN_URL`、`GASH_RETURN_REDIRECT`、`GASH_NOTIFY_URL`、`GASH_RECONCILE_INTERVAL_MS`。
- 文件：README（GASH 章節、環境變數、API 摘要）、`docs/architecture.md`（7.1 GASH 章節與資料表）。

### 驗證紀錄（本機，測試資料庫 `GASH_PASSWORD/KEY/IV` 用官方 Sample Code 範例值）

- 壓碼交叉驗證：同一組 CID／COID／CUID／AMOUNT 在 PHP（官方 `Cryptography.php`）與 `server/gash.js` 產生的 ERQC／ERPC 完全一致（例：`Y6imFyGVy831wBBHSwwqF/e9x5U=`、`VoftLe0l6xIHKUHZJ54+NBy7x5w=`）。
- 建立訂單 → `201`（`G2N26112605422703E756`，3,000 TWD／3,000 點）；`checkout` 頁面帶正確 `MID`、`USER_ACCTID=ktj2`、`ORDER_TYPE=E` 的 BASE64 電文。
- 實際以瀏覽器點擊方案 → GPS 測試環境顯示「確認訂單資訊 TWD 300」（GPS 訂單編號 `GP261126S0000007`），代表 ERQC 與電文格式已被測試環境接受。
- 模擬 GPS 回傳成功電文（自建 ERPC）→ 入帳 3,000 點、帳本新增「GASH 儲值 3000 TWD」；重送同一電文回「不重複給點」，點數不變。
- 請款 SOAP 確實送達 `settle.asmx`（假交易回 `RCODE 9999`，已記錄並由批次重試）。
- 後台「GASH 儲值」頁：訂單列表、明細（事件時間軸與電文）正常顯示。
- `npm run lint` 0 error、`npm run build` 三平台成功。

### 待辦

1. 向樂點技術窗口取得 **交易密碼 `$p`、密鑰 1 `$k`、密鑰 2 `$v`** 填入正式站 `.env` 後重啟；未填入前前台顯示「線上儲值尚未開通」。
2. 正式站 `.env` 需補 `GASH_ENV=production`、`GASH_RETURN_REDIRECT=https://play.ktj888.com`、`GASH_RETURN_URL=https://play.ktj888.com/api/payment/gash/return`。
3. 主動通知網址已在申請書登記 `https://play.ktj888.com/api/payment/callback`（測試區另加 `?env=test`），上線後請樂點開通白名單 IP `8.216.37.21`。
4. 依說明書「測試完成回覆」流程，回覆交易／請款／查單的 BASE64 電文給樂點驗證；若交易被導向 GASH 風控 OTP 頁，需截圖併同 Base64 回填表單的「風控驗證頁籤」。
5. `PAY_STATUS=C`（已調退）目前只鎖定狀態為 `CHARGEBACK`，點數回收仍由人工處理，尚未自動扣回。
6. 儲值方案面額（`gashPacks`）目前寫在前端常數，如需後台可調整需再開設定。

## 2026-11-25：新增簡訊驗證碼登入（官網＋前台）

需求：除了帳密與 LINE 之外，再提供「簡訊驗證碼」登入方式；帳號規則為手機必須先綁定會員。

### 完成項目

- 後端
  - `server/sms.js`：簡訊發送 adapter，支援 `mock`（預設，只寫 log）、`mitake`（三竹 SmSend）、`every8d`（互動資通），可用 `SMS_API_URL` 覆寫端點。
  - `POST /api/auth/sms/request`：檢查門號已綁定會員、60 秒冷卻、每小時 5 封，寫入驗證碼雜湊後發送簡訊。
  - `POST /api/auth/sms/verify`：比對雜湊（錯 5 次失效）、建立 session；停用帳號會擋下。
  - `GET /api/auth/methods`：回傳目前可用登入方式，前端據此顯示頁籤。
  - `PATCH /api/admin/members/:id/phone`：後台綁定／解除手機，寫入稽核紀錄。
- 資料庫
  - `users.phone`（部分唯一索引）、`sms_codes` 表（只存 `sha256(phone:code)`、嘗試次數、到期時間、來源 IP）。
- 前端
  - 新增共用元件 `packages/shared/SmsLoginForm.jsx` 與 `sms-login.css`（樣式自帶）。
  - 官網會員彈窗、前台登入頁加入「手機登入」頁籤（未設定簡訊商時自動隱藏）。
  - 後台會員明細新增「登入用手機」顯示與綁定欄位，列表也顯示遮罩後的門號。
- 設定：`.env`／`.env.example` 新增 `SMS_PROVIDER`、`SMS_ACCOUNT`、`SMS_PASSWORD`、`SMS_SENDER`、`SMS_API_URL`、`SMS_DEV_ECHO`。

### 驗證紀錄（本機，`SMS_PROVIDER=mock`）

- 未綁定門號申請 → `404`「此手機尚未綁定會員帳號」
- 60 秒內重複申請 → `429`；錯誤驗證碼 → `401` 且累計嘗試次數
- 正確驗證碼 → `200` 並取得 session，`/api/me` 回傳 `phoneBound: true`、`phoneMasked: 0987***321`
- 官網會員彈窗與前台登入頁皆可完成「輸入手機 → 收驗證碼 → 登入」，版面遮罩後台綁定同步更新
- 後台會員明細綁定手機 → `200`、會員列表與明細立即顯示遮罩號碼
- `npm run lint` 0 error、`npm run build` 三平台成功

### 待辦

1. 取得簡訊商金鑰後在 `.env` 設定 `SMS_PROVIDER`／`SMS_ACCOUNT`／`SMS_PASSWORD`（三竹或 Every8D），重啟服務後「手機登入」頁籤會自動出現。
2. 正式環境若要短期用測試模式，可設 `SMS_DEV_ECHO=1`（驗證碼會回傳到前端，**不建議長期開啟**）。
3. 會員自助綁定手機（目前僅後台可綁定）。

## 2026-11-25：官網新增 LINE Login

需求：`https://ktj.ktj888.com/` 要以 LINE 帳號登入（LINE Login Channel `2012791168`）。

### 完成項目

- 後端（`server/api.js`）
  - `GET /api/auth/line`：產生 state 寫入 `ktj_line_state` Cookie（HttpOnly、SameSite=Lax、10 分鐘），302 到 `access.line.me/oauth2/v2.1/authorize`（`scope=profile`）。
  - `GET /api/auth/line/callback`：驗證 state → 以 `code` 換 access token → 取 `/v2/profile` → 建立／取得會員 → 建立 session → 導回 `/?line=ok`。
  - 錯誤一律以 `/?line=<reason>` 導回（state／cancelled／token／profile／inactive／error／unavailable），secret 只留在伺服器端。
  - 兩個端點加上 rate limit（15 分鐘 30 次）。
- 資料庫（`server/database.js`）
  - `users` 新增 `line_user_id`（部分唯一索引）、`line_picture_url`。
  - `findOrCreateLineUser()`：同一個 LINE User ID 對應同一會員；首次登入自動建立帳號（`email = line-{userId}@line.local`、密碼為隨機值）。
- 官網（`src/App.jsx`、`src/App.css`）
  - 頁首登入 CTA 改為「LINE 登入」（LINE 綠），會員彈窗新增「使用 LINE 登入」與「或使用電子郵件」分隔線。
  - 讀取 `?line=` 結果顯示提示並清除參數；登入後頁首自動顯示暱稱點數、登出與管理後台捷徑。
- 前台（`apps/player/src/App.jsx`）：會員中心對 LINE 帳號顯示「以 LINE 登入」而非佔位信箱。
- 環境變數：`.env`／`.env.example` 新增 `LINE_CHANNEL_ID`、`LINE_CHANNEL_SECRET`、`LINE_CALLBACK_URL`（`.env` 已被 `.gitignore` 排除）。

### 驗證紀錄

- `GET /api/auth/line` → 302，Location 帶 `client_id=2012791168`、`redirect_uri=http://localhost:4173/api/auth/line/callback`、`state`、`scope=profile`，並寫入 `ktj_line_state` Cookie
- 無 state 的回呼 → 302 到 `/?line=state`
- 暫存資料庫測試 `findOrCreateLineUser`：首次建立會員、第二次登入對應同一帳號
- 現有 `data/kingtanji.sqlite` 已完成欄位與唯一索引遷移
- `npm run lint` 0 error、`npm run build` 三平台成功
- 官網實際點擊「LINE 登入」→ 正確導向 LINE，但 LINE 回 `400 Invalid redirect_uri`（尚未在 LINE 後台登記本機網址，屬預期）

### 待辦

1. 在 LINE Developers → Login Channel → Callback URL 登記 `https://ktj.ktj888.com/api/auth/line/callback`（本機開發再加 `http://localhost:4173/api/auth/line/callback`）。
2. 正式機 `.env` 補 `LINE_CHANNEL_ID`、`LINE_CHANNEL_SECRET`、`LINE_CALLBACK_URL=https://ktj.ktj888.com/api/auth/line/callback` 後重啟 `ktj.service`。
3. Channel secret 曾以明文在對話中傳遞，建議到 LINE 後台重新發行一組並更新 `.env`。
4. 既有電子郵件會員的 LINE 綁定流程尚未提供（目前需人工更新 `users.line_user_id`）。

### 部署紀錄（2026-11-25 13:51）

- 正式機 `.env` 已具備 `LINE_CHANNEL_ID` / `LINE_CHANNEL_SECRET` / `LINE_CALLBACK_URL`（由管理者填入）
- rsync 同步 `server/`、`src/`、`apps/player/src/`、`packages/shared/legal.js`、`vite.config.js` 與文件
- 以 `/usr/local/lib/node22/bin`（Node 22.23.3）建置三平台後 `systemctl restart ktj`
- 重啟前以 `db.backup()` 備份資料庫：`/data/backups/kingtanji-2026-11-25055105.sqlite`
- 驗證：`/api/auth/line` → 302 到 LINE（`redirect_uri=https://ktj.ktj888.com/api/auth/line/callback`、`Scope=profile`、Cookie `Domain=.ktj888.com; Secure`）；LINE 登入頁正常開啟（未再出現 `400 Invalid redirect_uri`）
- 官網與前台的 `/privacy`、`/terms` 皆回 200；正式資料庫已完成 `line_user_id` / `line_picture_url` 遷移與唯一索引
- 清除先前驗證用的 3 筆測試金流回呼（id 6–8，body 為 `{"test":1}` 等）

## 2026-11-25：新增隱私權政策與服務條款頁（LINE 登入用）

LINE Login Channel 需要公開的 **Privacy policy URL** 與 **Terms of use URL**，因此官網與前台各新增兩個免登入頁面。

### 完成項目

- 新增 `packages/shared/legal.js`：隱私權政策（13 節）與服務條款（15 節）完整草稿，含 LINE Login 個資說明、Cookie、當事人權利、點數與儲值、停權、準據法等；兩站共用同一份內容。
- 官方網站：新增 `/privacy`、`/terms` 實體路徑（另支援 `?page=` 舊寫法）、footer 連結改導向實體頁、`history.pushState` + `popstate` 同步網址、分頁標題隨頁面更新。
- 前台遊戲平台：在登入判斷前攔截法務頁，未登入即可閱讀；登入頁「會員服務條款／隱私權政策」與 footer 皆加入連結。
- 樣式：官網（`src/App.css`）與前台（`apps/player/src/player.css`）各自加入法務頁版型與手機斷點。
- 建置設定：官網 `vite.config.js` 加入 `@shared` 別名，供匯入共用條文。

### 驗證紀錄

- `npm run lint`：0 error（僅既有 fast-refresh／set-state-in-effect 警告）
- `npm run build`：官網、前台、後台皆建置成功
- 路由：`/privacy`、`/terms`、`?page=terms` 於 4173／5174 皆回 200
- 瀏覽器驗證：官網 footer 點「隱私權政策」→ 網址變 `/privacy`；頁籤切換與上一頁正常；「回首頁」回到 `/`；前台 `/privacy` 未登入可讀、標題為「隱私權政策｜金探吉遊戲平台」

### 待辦

1. 上線後於 LINE Developers 填入 `https://ktj.ktj888.com/privacy`、`https://ktj.ktj888.com/terms`（或前台對應網址）。
2. 條文為依現有功能撰寫之草稿，正式營運前請法務複核，並補上營運主體公司名稱、統一編號與登記地址。
3. 目前客服聯絡僅列官方 LINE `@888jtj`，如有正式客服信箱需一併補上。

## 2026-11-23：play／admin 子網域 SSL 補齊

問題：`play.ktj888.com`、`admin.ktj888.com` 沒有專屬 vhost，落到 `conf/vhost/0.conf`（`CN=default.local` 自簽憑證，2026-06-24 已過期），瀏覽器顯示「你的連線不是私人連線」；`admin` 甚至走純 HTTP，導致 `secure: true` 的 session cookie 無法寫入而無法登入。

處理（伺服器 `8.216.37.21`，Apache `/usr/local/apache`，SSH port 21221）：

- 備份 vhost：`/data/backups/vhost-2026-11-23-113927`
- 新增 `conf/vhost/play.ktj888.com.conf`、`conf/vhost/admin.ktj888.com.conf`
  - `:80` 保留 `/var/www/letsencrypt` acme 驗證目錄，其餘 301 轉 HTTPS
  - `:443` 反向代理到 `127.0.0.1:5174`（play）與 `127.0.0.1:5175`（admin），並帶 `X-Forwarded-Proto: https`
- 憑證：`acme.sh --home /root/.acme.sh`（對齊既有續約 cron）簽發 `play.ktj888.com` + SAN `admin.ktj888.com`，安裝到 `/usr/local/apache/conf/ssl/play.ktj888.com.{crt,key}`，`--reloadcmd "systemctl reload httpd"`，效期 2026-11-23 ~ 2027-02-21，續約排定 2027-01-21
- 驗證：三網域 `Verify return code: 0 (ok)`、HTTP 皆 301、`https` 首頁 200、前端 JS bundle 200、`/api/site` 200、`/api/auth/login` 401（預期）
- Node 埠（4173／5174／5175／4000）外部不可達，僅 Apache 80／443 對外

備註：首次簽發誤存到 `/home/elvis/.acme.sh`（SSH 登入時 `$HOME=/home/elvis`），已改用 `--home /root/.acme.sh` 重簽並刪除舊目錄。

### 客服管理者帳號

- 透過後台 `POST /api/admin/staff` 建立 `cs@ktj.local`（顯示名稱「客服人員」，`role = admin`），操作紀錄 `staff.create` 已寫入 `admin_audit_logs`
- 三個站共用同一個資料庫，因此同一組帳密在 `play`／`admin`／`ktj` 皆可登入（已驗證 play 登入後在 admin 呼叫 `/api/me` 取得同一 session）
- `elvis@ktj.local`（平台管理員）保留不動
- 密碼不寫入任何文件，由管理者自行轉交；`.local` 為假網域，**無法收信，因此無法使用「忘記密碼」流程**，只能由其他管理員在後台重設

## 2026-11-21（下午）：合併正式站 PGA 整合

正式站 `/data/wwwroot/ktj`（`ktj.service`、`ktj.ktj888.com`）已在上線版本中直接加入 PGA 遊戲供應商整合，且尚未提交。為避免三平台版本覆蓋後遊戲大廳失效，已將 PGA 功能合併回本專案：

- `server/pga.js`：PGA API 簽章客戶端（launch、providers、games、player、wallet）
- `server/database.js`：`payment_callbacks`、`pga_transfers`、`pga_games`、`pga_providers`、`pga_wallet_transactions`
- `server/api.js`：`/api/payment/callback`、`/api/pga/wallet/*`、`/api/game/catalog`、`/api/game/config`、`/api/game/launch`、`/api/game/wallet/*`、後台 `games/sync` 與 `payment-callbacks`
- 前台平台：合作廠商遊戲分類／搜尋／分頁、遊戲啟動視窗、免轉錢包與轉入轉出流程、錢包頁遊戲餘額
- 後台：遊戲目錄「同步 PGA 目錄」、金流回調列表與內容檢視
- 已驗證：`npm run build` 三平台成功；`/api/game/catalog`、`/api/payment/callback`、後台回調查詢正常（本機無 PGA 金鑰時同步正確回 502）

部署前置：

- 正式機 `.env` 已有 `PGA_*` 設定，合併後不需重填
- `play.ktj888.com`、`admin.ktj888.com` 尚未設定 DNS，切換前需新增 A 記錄與 Apache vhost
- 切換前已備份 `/data/backups/ktj-20261121-155115.tar.gz`

部署結果（2026-11-21 15:57）：

- 已同步程式到 `/data/wwwroot/ktj`（保留 `.env`、`data`、`node_modules`、`public`）
- 以 Node 22 建置三平台：`VITE_PLAYER_URL=https://play.ktj888.com`、`VITE_ADMIN_URL=https://admin.ktj888.com`、`VITE_OFFICIAL_URL=https://ktj.ktj888.com`
- `.env` 補上 `COOKIE_DOMAIN=.ktj888.com`、`COOKIE_SAMESITE=lax`、`CORS_ORIGINS` 與三個連接埠（原檔備份為 `.env.bak.20261121-155727`）
- `ktj.service` 重啟成功：官網 4173、前台 5174、後台 5175、API 4000
- 驗證：`ktj.ktj888.com` 200、管理員登入正常、PGA 目錄同步 408 款、金流回調資料保留
- ~~待辦：`play`／`admin` DNS A 記錄、Apache vhost 與 acme.sh 憑證~~ → 已於 2026-11-23 完成（見上方）

## 2026-11-21：三平台拆分

### 完成項目

- **架構調整**：由單一網站改為「一個 API ＋ 三個前端」
  - 官方網站：`src/`（原有介紹頁保留）
  - 前台遊戲平台：`apps/player/`（新）
  - 後台管理系統：`apps/admin/`（新）
  - 共用層：`packages/shared/`（API 客戶端、theme、UI）
- **後端**
  - 將所有路由集中到 `server/api.js`，`server/index.js` 只負責啟動與靜態服務
  - 新增 CORS 白名單、跨子網域 Cookie（`COOKIE_DOMAIN` / `COOKIE_SAMESITE`）
  - 新增 `/api/site`、遊戲啟動、修改暱稱、變更密碼
  - 後台新增遊戲編輯／刪除、會員查詢與明細、停用會員、公告編輯／刪除、操作紀錄、系統設定、工作人員帳號
  - 資料庫遷移：`users.is_active`、`games.description`、`games.launch_url`、`games.sort_order`、`admin_audit_logs`、`settings`
- **前台遊戲平台**
  - 登入／註冊頁、推薦碼帶入、遊戲大廳（分類、搜尋）、遊戲啟動頁（未串接提示）
  - 錢包（餘額、測試儲值、帳本）、推薦好友、會員中心（暱稱、密碼、VIP 說明連結）
  - 手機底部導覽與桌面版選單
- **後台管理系統**
  - 工作人員登入（非管理員會被登出並提示）
  - 營運總覽（會員、今日註冊、點數、遊戲、推薦、登入數、今日儲值）
  - 遊戲目錄（新增、編輯、上下架、刪除、啟動網址、排序）
  - 會員管理（搜尋、分頁、明細、帳本、點數異動、停用）
  - 活動公告（新增、顯示／隱藏、刪除）
  - 推薦紀錄、操作紀錄、系統設定（前台公告、維護模式）、工作人員帳號
- **工具與文件**
  - `npm run dev` 一鍵啟動三平台；`npm run build` 依序建置三個前端；`npm run seed:demo` 寫入展示遊戲
  - README 改寫、新增 `docs/architecture.md`、本進度文件

### 驗證紀錄

- `npx oxlint`：0 error（僅 React fast-refresh／set-state-in-effect 警告）
- `npm run build`：官網、前台、後台皆建置成功
- API 煙霧測試：會員註冊、登入、測試儲值、帳本、遊戲列表、遊戲啟動（409 未串接）
- 後台 API：管理員登入、總覽、遊戲、會員搜尋與明細、設定、工作人員、操作紀錄皆正常
- 瀏覽器驗證：前台登入 → 大廳 → 遊戲頁；後台登入 → 總覽 → 遊戲目錄 → 會員明細（含帳本）
- 測試帳號與暫存腳本已清除

### 後續待辦

1. 串接遊戲供應商 API，填入 `games.launch_url` 並處理 token／座艙參數。
2. 串接第三方金流，移除正式環境的測試儲值（目前正式環境已回 404）。
3. 推薦獎勵規則（點數、門檻、防弊）與自動發放。
4. 後台角色分級（管理員／營運／客服）與雙因素驗證。
5. 官網 SEO（sitemap、結構化資料、Open Graph）與前台 PWA／桌面捷徑。
6. 將 94MB 素材移至 CDN 或物件儲存，前端改讀 CDN 網址。
7. 建立 E2E 測試（Playwright）涵蓋三平台的登入與點數異動流程。
