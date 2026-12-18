import { useEffect, useState } from 'react'
import { api } from './api.js'
import './sms-login.css'

// 手機簡訊驗證碼登入（官網會員彈窗與前台登入頁共用）。
// 規則由後端決定：手機必須先由客服綁定會員，才能以此方式登入。
export default function SmsLoginForm({ onAuthenticated, notify, onCancel }) {
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [stage, setStage] = useState('phone')
  const [busy, setBusy] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [devCode, setDevCode] = useState('')

  useEffect(() => {
    if (seconds <= 0) return undefined
    const timer = window.setTimeout(() => setSeconds((value) => value - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [seconds])

  async function requestCode(event) {
    event?.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      const result = await api('/api/auth/sms/request', {
        method: 'POST',
        body: JSON.stringify({ phone }),
      })
      setStage('code')
      setCode('')
      setSeconds(60)
      setDevCode(result.devCode || '')
      notify('驗證碼已發送，請於 5 分鐘內完成登入。')
    } catch (error) {
      notify(error.message)
    } finally {
      setBusy(false)
    }
  }

  async function verifyCode(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      const result = await api('/api/auth/sms/verify', {
        method: 'POST',
        body: JSON.stringify({ phone, code }),
      })
      onAuthenticated(result.user)
    } catch (error) {
      notify(error.message)
      setBusy(false)
    }
  }

  const isCodeStage = stage === 'code'

  return (
    <form className="ktj-sms" onSubmit={isCodeStage ? verifyCode : requestCode}>
      <div className="ktj-sms-field">
        <label htmlFor="ktj-sms-phone">手機號碼</label>
        <input
          id="ktj-sms-phone"
          type="tel"
          inputMode="numeric"
          autoComplete="tel"
          placeholder="0912345678"
          value={phone}
          readOnly={isCodeStage}
          onChange={(event) => setPhone(event.target.value.replace(/[^\d\s+-]/g, ''))}
          required
        />
        {!isCodeStage && <small>手機需先由客服綁定會員帳號，才能以此方式登入。</small>}
      </div>

      {isCodeStage && (
        <div className="ktj-sms-field">
          <label htmlFor="ktj-sms-code">驗證碼</label>
          <input
            id="ktj-sms-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            placeholder="6 位數驗證碼"
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
            required
            autoFocus
          />
          <small>
            驗證碼 5 分鐘內有效。
            {devCode && <strong className="ktj-sms-devcode">測試模式驗證碼：{devCode}</strong>}
          </small>
        </div>
      )}

      <button
        className="ktj-sms-submit"
        type="submit"
        disabled={busy || (isCodeStage && code.length !== 6) || (!isCodeStage && phone.replace(/\D/g, '').length < 10)}
      >
        {busy ? '處理中…' : isCodeStage ? '驗證並登入' : '發送驗證碼'}
      </button>

      {isCodeStage && (
        <div className="ktj-sms-actions">
          <button className="ktj-sms-link" type="button" onClick={() => { setStage('phone'); setCode(''); setSeconds(0) }}>
            更改號碼
          </button>
          <button className="ktj-sms-link" type="button" onClick={requestCode} disabled={busy || seconds > 0}>
            {seconds > 0 ? `重新發送（${seconds}s）` : '重新發送驗證碼'}
          </button>
        </div>
      )}

      {onCancel && (
        <button className="ktj-sms-link ktj-sms-back" type="button" onClick={onCancel}>
          改用電子郵件登入
        </button>
      )}
    </form>
  )
}
