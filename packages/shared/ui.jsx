import { useCallback, useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'

export function useToast() {
  const [message, setMessage] = useState('')
  const timerRef = useRef(null)

  const notify = useCallback((value) => {
    setMessage(value)
    window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => setMessage(''), 3400)
  }, [])

  useEffect(() => () => window.clearTimeout(timerRef.current), [])

  const toast = message ? <div className="ktj-toast" role="status">{message}</div> : null
  return { notify, toast }
}

export function Dialog({ title, eyebrow = '金探吉', onClose, children, wide = false }) {
  useEffect(() => {
    const handleKey = (event) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [onClose])

  return (
    <div
      className="ktj-dialog-backdrop"
      role="presentation"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section className={`ktj-dialog ${wide ? 'ktj-dialog-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="ktj-dialog-heading">
          <div>
            <small>{eyebrow}</small>
            <h2>{title}</h2>
          </div>
          <button className="ktj-dialog-close" type="button" onClick={onClose} aria-label="關閉">
            <X size={18} />
          </button>
        </div>
        {children}
      </section>
    </div>
  )
}

export function Field({ label, hint, children }) {
  return (
    <label className="ktj-field">
      {label}
      {children}
      {hint && <span className="ktj-field-hint">{hint}</span>}
    </label>
  )
}

export function Spinner({ label = '正在載入資料…' }) {
  return <div className="ktj-spinner">{label}</div>
}

export function EmptyState({ icon, title, description, action }) {
  return (
    <div className="ktj-empty">
      {icon}
      <strong>{title}</strong>
      {description && <p>{description}</p>}
      {action}
    </div>
  )
}
