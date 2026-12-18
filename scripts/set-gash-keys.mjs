#!/usr/bin/env node
// GASH 交易金鑰設定工具（只在伺服器端執行，金鑰不會出現在指令參數或版本控制中）。
//
// 用法：
//   node scripts/set-gash-keys.mjs          # 互動輸入 $p / $k / $v
//   node scripts/set-gash-keys.mjs --check  # 只檢查目前 .env 的設定是否可用
//   GASH_PASSWORD=... GASH_KEY=... GASH_IV=... node scripts/set-gash-keys.mjs --from-env
//                                           # 從環境變數寫入（可搭配 read -s 避免輸入被看見）
//
// 完成後會備份原 .env，並提示重啟服務：systemctl restart ktj
import { readFileSync, writeFileSync, copyFileSync, existsSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'
import { resolve } from 'node:path'
import { createCipheriv, createHash } from 'node:crypto'

const envPath = resolve(process.env.ENV_FILE || '.env')

const readEnv = () => {
  if (!existsSync(envPath)) {
    console.error(`找不到 ${envPath}，請在專案根目錄執行。`)
    process.exit(1)
  }
  const text = readFileSync(envPath, 'utf8')
  const values = {}
  for (const line of text.split('\n')) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line)
    if (match) values[match[1]] = match[2]
  }
  return { text, values }
}

const mask = (value) => {
  if (!value) return '(空)'
  if (value.length <= 6) return '*'.repeat(value.length)
  return `${value.slice(0, 2)}${'*'.repeat(Math.max(4, value.length - 4))}${value.slice(-2)}`
}

const decodeKey = (label, base64, expected) => {
  const buffer = Buffer.from(String(base64 || ''), 'base64')
  if (!base64) throw new Error(`${label} 不可空白。`)
  if (buffer.length !== expected) {
    throw new Error(`${label} 解碼後應為 ${expected} bytes，目前是 ${buffer.length} bytes（請確認是 BASE64 原值）。`)
  }
  return buffer
}

// 用實際壓碼流程做自我檢查：能算出 ERQC 代表三組金鑰格式都正確。
const buildErqc = ({ password, key, iv }) => {
  const plain = `C000000000000${'TESTORDER0001'}TWD00000000010000${password}`
  const cipher = createCipheriv('des-ede3-cbc', decodeKey('GASH_KEY', key, 24), decodeKey('GASH_IV', iv, 8))
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]).toString('base64')
  return createHash('sha1').update(encrypted, 'utf8').digest('base64')
}

const { text, values } = readEnv()
const checkOnly = process.argv.includes('--check')
const fromEnv = process.argv.includes('--from-env')

console.log(`檔案：${envPath}`)
console.log(`環境：${values.GASH_ENV || '(未設定)'}   MID：${values.GASH_MID || '(未設定)'}   CID：${values.GASH_CID || '(未設定)'}`)
console.log(`目前 GASH_PASSWORD：${mask(values.GASH_PASSWORD)}`)
console.log(`目前 GASH_KEY：${mask(values.GASH_KEY)}`)
console.log(`目前 GASH_IV：${mask(values.GASH_IV)}`)

if (checkOnly) {
  try {
    const erqc = buildErqc({ password: values.GASH_PASSWORD, key: values.GASH_KEY, iv: values.GASH_IV })
    console.log(`\n✅ 金鑰格式可用，測試 ERQC = ${erqc}`)
    console.log('若前台仍顯示未開通，請確認服務已重啟（systemctl restart ktj）。')
  } catch (error) {
    console.log(`\n❌ ${error.message}`)
    console.log('請執行 node scripts/set-gash-keys.mjs 重新輸入。')
    process.exitCode = 1
  }
} else {
  if (!values.GASH_CID) {
    console.error('\n.env 沒有 GASH_CID，請先完成 GASH_MID／GASH_CID 設定。')
    process.exit(1)
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  try {
    let password
    let key
    let iv
    if (fromEnv) {
      // 由環境變數帶入（建議搭配 bash 的 read -s，避免金鑰留在 shell history）。
      password = String(process.env.GASH_PASSWORD || '').trim()
      key = String(process.env.GASH_KEY || '').trim()
      iv = String(process.env.GASH_IV || '').trim()
    } else {
      console.log('\n金鑰在樂點的「（商戶名）–正式環境設定資訊.xlsx」內：交易密碼 = $p、密鑰 1 = $k、密鑰 2 = $v')
      password = (await rl.question('交易密碼 $p（GASH_PASSWORD）：')).trim()
      key = (await rl.question('交易密鑰 1 $k（GASH_KEY，BASE64）：')).trim()
      iv = (await rl.question('交易密鑰 2 $v（GASH_IV，BASE64）：')).trim()
    }

    const erqc = buildErqc({ password, key, iv })

    const next = { GASH_PASSWORD: password, GASH_KEY: key, GASH_IV: iv }
    let output = text
    for (const [name, value] of Object.entries(next)) {
      const pattern = new RegExp(`^${name}=.*$`, 'm')
      output = pattern.test(output) ? output.replace(pattern, `${name}=${value}`) : `${output.replace(/\n*$/, '\n')}${name}=${value}\n`
    }

    const backupPath = `${envPath}.bak.${Date.now()}`
    copyFileSync(envPath, backupPath)
    writeFileSync(envPath, output, { mode: 0o600 })

    console.log('\n✅ 已寫入 .env')
    console.log(`   GASH_PASSWORD：${mask(password)}`)
    console.log(`   GASH_KEY：${mask(key)}`)
    console.log(`   GASH_IV：${mask(iv)}`)
    console.log(`   測試 ERQC：${erqc}`)
    console.log(`   原檔備份：${backupPath}`)
    console.log('\n接著重啟服務讓設定生效：')
    console.log('  systemctl restart ktj')
    console.log('  curl -s https://play.ktj888.com/api/payment/gash/config   # configured 應為 true')
  } catch (error) {
    console.error(`\n❌ ${error.message}`)
    process.exitCode = 1
  } finally {
    rl.close()
  }
}
