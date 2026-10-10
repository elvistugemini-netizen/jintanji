// 依設計稿（1首頁／精選遊戲／活動資訊／操作說明_VIP）整理的靜態內容。
// 版權與活動文案皆沿用設計稿文字，優惠與法規說明則保留平台既有合規文字。

export const brand = {
  name: '金探吉',
  tagline: '刺激快感一觸即發',
  lineId: '@888jtj',
  lineUrl: 'https://line.me/R/ti/p/@888jtj',
  facebookName: '金探吉娛樂城',
}

export const featuredCategories = [
  { name: '公道伯', image: '/assets/category-gongdaobo.png' },
  { name: '電子', image: '/assets/category-slots.png' },
  { name: '棋牌', image: '/assets/category-cards.png' },
  { name: '街機', image: '/assets/category-arcade.png' },
]

// 合作夥伴：設計稿列出四個品牌，官方 LOGO 檔尚未提供，先以字標方式呈現同一組名單。
export const partners = [
  { name: '皇家電子', en: 'ROYAL SLOT GAMING' },
  { name: 'GLG', en: '' },
  { name: 'ZEBRA', en: 'ZEBRA GAMING' },
  { name: 'ATG', en: 'ATG GAMES' },
]

export const gamesPageCopy = {
  heading: '精選遊戲',
  subheading: '｜公道伯獨家遊戲',
  paragraphs: [
    '《金探吉娛樂城》精心打造多款獨家遊戲，讓玩家體驗創新玩法與經典街機的樂趣！無論是旗下最新熱門遊戲、趣味滿滿的休閒挑戰，還是結合策略與技巧的競技遊戲，這裡應有盡有！',
    '《馴龍的幸運》致敬影集「魷魚遊戲」，體驗高報酬的互動遊戲，挑戰極限，贏取豐富獎勵！',
    '《三國經典場景再現！》以「三英戰呂布」為主題，打造獨特的老虎機玩法，帶你回到群雄爭霸的戰場！',
    '《公道伯財神》專屬「公道伯」形象設計，結合傳統財神元素，轉動間體驗財運降臨的快感！',
  ],
  notices: [
    '※持續關注，更多獨家創新玩法遊戲持續推出※',
    '※本內容僅供娛樂與遊戲資訊參考，請遵守當地法規，理性娛樂※',
  ],
}

export const activitiesIntro = '下方為既有活動視覺與品牌宣傳設計稿，對應設計稿的活動版位；圖中活動文案與優惠內容仍須由平台正式公告後才會生效。'

export const vipCopy = {
  heading: 'VIP 等級',
  introduction: 'VIP 介紹',
  tableCaption: '詳細等級門檻、福利及時效請參考下表',
  tiers: [
    { label: 'VIP', level: 1, badge: '/assets/design/vip-badge-1.png' },
    { label: 'VIP', level: 2, badge: '/assets/design/vip-badge-2.png' },
    { label: 'VIP', level: 3, badge: '/assets/design/vip-badge-3.png' },
    { label: 'VIP', level: 4, badge: '/assets/design/vip-badge-4.png' },
    { label: 'VIP', level: 5, badge: '/assets/design/vip-badge-5.png' },
    { label: 'VVIP', level: 6, badge: '/assets/design/vip-badge-6.png' },
  ],
  rules: [
    '新註冊玩家 VIP 等級為 VIP1，綁定手機門號後可以升為 VIP2，首儲後即保有 VIP3 以上的 VIP 等級。',
    '玩家可在「我的」個人資訊確認當前 VIP 等級，VIP 說明中可確認玩家各 VIP 等級的權益及確認 VIP 有效期限。',
    'VIP3 以上 VIP 等級提升規則如下：當玩家當前的【累積儲值】或【累積投注】達到新的 VIP 等級，立即提升至該 VIP 等級，時效至當月月底。',
    '註：【累積儲值】、【累積投注】計算週期為當月份。',
    '每月首日凌晨 0 點會依據前 1 個月的【累積儲值】與【累積投注】，調整當月份的 VIP 等級，時效至當月月底。',
  ],
}

// 等級門檻與福利表：欄位順序為 VIP1 → VVIP 特，內容取自設計稿 VIP 說明頁。
export const vipRows = [
  { label: '累積儲值（一個月內）', values: ['綁定門號', '首儲', '1,000 元', '5,000 元', '10,000 元', '20,000 元'] },
  { label: '累積押注（一個月內）', values: ['–', '–', '5,000,000 金幣', '20,000,000 金幣', '50,000,000 金幣', '80,000,000 金幣'] },
  { label: '送禮額度（每日）', values: ['×', '80,000 金幣', '500,000 金幣', '2,000,000 金幣', '無限制', '無限制'] },
  { label: '送禮次數（每日）', values: ['×', '10 次', '20 次', '50 次', '無限次', '無限次'] },
  { label: '會員期限', values: ['永久', '永久', '1 個月', '1 個月', '1 個月', '2 個月'] },
  { label: '發財金', values: ['×', '300 金幣', '500 金幣', '800 金幣', '1,000 金幣', '3,000 金幣'] },
  { label: '私人聊天', values: ['×', '○', '○', '○', '○', '○'] },
  { label: '公用頻道', values: ['○', '○', '○', '○', '○', '○'] },
  { label: '紅包', values: ['×', '0.2%', '0.2%', '0.3%', '0.4%', '0.5%'] },
]

export const vipNotice = '※ VIP 制度、門檻與獎勵內容依設計稿整理，實際生效規則與時效以平台正式公告為準。'

export const serviceInfo = [
  { id: 'service', label: '客服時間', value: '09:00–00:00' },
  { id: 'maintenance', label: '維護時間', value: '每週三 11:00–14:00' },
  { id: 'line', label: '官方LINE', value: '@888jtj' },
  { id: 'facebook', label: 'FACEBOOK', value: '金探吉娛樂城' },
]

export const siteDisclaimer = [
  '※登入並進行遊戲，即表示您同意並遵守隱私權政策、會員服務條款及遊戲管理規範。',
  '本遊戲內容包含棋牌、益智及娛樂類，無現金交易或賭博，請使用者切勿進行非法遊戲幣交易。遊戲免費提供，但另有虛擬遊戲幣、物品等付費服務。',
  '※為保障未成年人的權益，我們嚴格禁止未滿 18 歲者進行本遊戲，請理解並遵守相關法規。如有違規，後果自負。感謝您的合作。',
]

export const legalDocuments = [
  {
    name: '免責聲明',
    body: '平台上的遊戲內容、活動資訊與設計素材僅供娛樂與參考，實際可使用的服務、點數與獎勵，以平台正式公告為準。',
  },
  {
    name: '服務條款',
    body: '會員帳號、點數使用與帳務異動均依平台發布的會員服務條款辦理；正式條款將於服務上線前完整公告。',
  },
  {
    name: '隱私權政策',
    body: '平台僅蒐集提供會員服務所必需的帳號資料，並依個人資料保護相關規範保存與使用；完整政策將於上線前公告。',
  },
  {
    name: '遊戲規章',
    body: '禁止未滿 18 歲者註冊與遊玩、禁止任何非法遊戲幣交易；如有違規，平台得依遊戲規章處理帳號與點數。',
  },
]

export const legalNotice = '本頁為設計稿對齊階段的摘要說明，完整條款內容以平台正式公告為準。'
