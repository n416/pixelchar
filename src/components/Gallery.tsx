import type { Character } from '../types'
import { downloadDataUrl } from '../lib/pixelate'

interface Props {
  characters: Character[]
  selectedId: string | null
  onSelect: (id: string) => void
  onDelete: (id: string) => void
}

export function Gallery({ characters, selectedId, onSelect, onDelete }: Props) {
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
                title="削除"
                onClick={(e) => {
                  e.stopPropagation()
                  if (confirm(`「${c.name}」を削除しますか？（アクションも消えます）`)) onDelete(c.id)
                }}
              >
                🗑
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
