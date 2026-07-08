// 確認ダイアログを独自実装（window.confirm禁止ルール対応）。
// 削除確認などに使用。

import { useState } from 'react'

interface Props {
  message: string
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({ message, onConfirm, onCancel }: Props) {
  return (
    <div className="confirm-overlay" onClick={onCancel}>
      <div className="confirm-dialog" onClick={(e) => e.stopPropagation()}>
        <p className="confirm-message">{message}</p>
        <div className="confirm-actions">
          <button className="confirm-btn confirm-btn-cancel" onClick={onCancel}>
            キャンセル
          </button>
          <button className="confirm-btn confirm-btn-ok" onClick={onConfirm}>
            削除する
          </button>
        </div>
      </div>
    </div>
  )
}

/** 確認ダイアログの状態管理フック */
export function useConfirm() {
  const [pending, setPending] = useState<{ message: string; resolve: (ok: boolean) => void } | null>(null)

  function ask(message: string): Promise<boolean> {
    return new Promise((resolve) => {
      setPending({ message, resolve })
    })
  }

  function handleConfirm() {
    pending?.resolve(true)
    setPending(null)
  }

  function handleCancel() {
    pending?.resolve(false)
    setPending(null)
  }

  return { pending, ask, handleConfirm, handleCancel }
}
