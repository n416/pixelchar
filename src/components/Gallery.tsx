// ギャラリーコンポーネント。保存済みキャラクター一覧を表示。
// 削除確認にカスタムダイアログを使用（window.confirm禁止ルール対応）。

import { useState } from 'react'
import type { Character } from '../types'
import { downloadDataUrl } from '../lib/pixelate'
import { ConfirmDialog } from './ConfirmDialog'

interface Props {
  characters: Character[]
  selectedId: string | null
  onSelect: (id: string) => void
  onDelete: (id: string) => void
  onEdit: (character: Character) => void
}

export function Gallery({ characters, selectedId, onSelect, onDelete, onEdit }: Props) {
  // 削除確認用の状態
  const [deleteTarget, setDeleteTarget] = useState<Character | null>(null)

  if (characters.length === 0)
    return (
      <div className="panel">
        <h2>ギャラリー</h2>
        <p className="hint">保存したキャラクターがここに並びます。</p>
      </div>
    )
  return (
    <div className="panel">
      <h2>ギャラリー</h2>
      <div className="gallery">
        {characters.map((c) => (
          <div
            key={c.id}
            className={`gallery-item ${c.id === selectedId ? 'gallery-item-active' : ''}`}
            onClick={() => onSelect(c.id)}
          >
            <img src={c.pixel} alt={c.name} className="sprite" />
            <div className="gallery-name">{c.name}</div>
            <div className="gallery-actions">
              <button
                className="icon-btn"
                title="PNG保存"
                onClick={(e) => {
                  e.stopPropagation()
                  downloadDataUrl(c.small, `${c.name}.png`)
                }}
              >
                ⬇
              </button>
              <button
                className="icon-btn"
                title="編集"
                onClick={(e) => {
                  e.stopPropagation()
                  onEdit(c)
                }}
              >
                ✏️
              </button>
              <button
                className="icon-btn"
                title="削除"
                onClick={(e) => {
                  e.stopPropagation()
                  setDeleteTarget(c)
                }}
              >
                🗑
              </button>
            </div>
          </div>
        ))}
      </div>

      {deleteTarget && (
        <ConfirmDialog
          message={`「${deleteTarget.name}」を削除しますか？（アクションも消えます）`}
          onConfirm={() => {
            onDelete(deleteTarget.id)
            setDeleteTarget(null)
          }}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  )
}
