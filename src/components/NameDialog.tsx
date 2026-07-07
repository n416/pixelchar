// キャラクター名入力用のカスタムモーダルダイアログ。
// window.prompt の代替。

import { useEffect, useRef, useState } from 'react'

interface Props {
  defaultValue: string
  onConfirm: (name: string) => void
  onCancel: () => void
}

export function NameDialog({ defaultValue, onConfirm, onCancel }: Props) {
  const [value, setValue] = useState(defaultValue)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    // マウント時にフォーカスして全選択
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])

  const handleSubmit = () => {
    if (value.trim()) onConfirm(value.trim())
  }

  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
        <h3>キャラクターを保存</h3>
        <label className="field">
          <span>名前を入力してください</span>
          <input
            ref={inputRef}
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSubmit()
              if (e.key === 'Escape') onCancel()
            }}
            placeholder="例: RedKnight"
          />
        </label>
        <div className="modal-actions">
          <button onClick={onCancel}>キャンセル</button>
          <button className="primary modal-confirm" onClick={handleSubmit} disabled={!value.trim()}>
            💾 保存
          </button>
        </div>
      </div>
    </div>
  )
}
