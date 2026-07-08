// 方向別ビューパネル。
// 4方向(正面/右/背面/左)を1回のSD生成(2x2キャラシート)でまとめて作る。
// 1回の生成で済むため速く、同一画像内生成なのでキャラの同一性が保たれる。

import type { Character, Direction } from '../types'
import { SHEET_DIRECTIONS } from '../lib/skeleton'

const LABELS: Partial<Record<Direction, string>> = {
  front: '正面',
  right: '右側面',
  back: '背面',
  left: '左側面',
}

interface Props {
  character: Character
  busy: boolean // アプリ全体のビジー (他ジョブ中はボタン無効化)
  generating: boolean // このパネルのジョブ実行中
  progress: number // 0..1
  onGenerate: (reroll: boolean) => void
  onEditView: (direction: Direction) => void
  onFlipView: (direction: Direction) => void
}

export function DirectionViews({ character, busy, generating, progress, onGenerate, onEditView, onFlipView }: Props) {
  const views = character.views ?? {}
  const hasViews = SHEET_DIRECTIONS.some((d) => views[d])

  return (
    <div className="panel direction-panel">
      <h2>
        方向別ビュー — {character.name}
        {hasViews && <span className="view-status-ok">✓ 生成済み</span>}
      </h2>
      <p className="hint">
        4方向を1枚のキャラシートとして同時生成するため、方向間で同一性が保たれます。
        アクション生成時は向きに合ったビューが参照画像として自動選択されます。
      </p>

      <div className="view-grid view-grid-8">
        {SHEET_DIRECTIONS.map((dir) => {
          const view = views[dir]
          return (
            <div key={dir} className={`view-card ${generating ? 'view-card-generating' : ''}`}>
              <div className="view-card-header">
                <span className="view-card-label">{LABELS[dir]}</span>
                <span className="view-card-dir">{dir}</span>
              </div>
              {view ? (
                <>
                  <img src={view.pixel} alt={LABELS[dir]} className="sprite view-sprite" />
                  <div className="view-card-btn-row">
                    <button className="view-card-btn" onClick={() => onEditView(dir)} title="このビューを編集">
                      ✏️ 編集
                    </button>
                    <button
                      className="view-card-btn"
                      disabled={busy}
                      onClick={() => onFlipView(dir)}
                      title="左右反転します（反転して生成されたビューを直す用）"
                    >
                      ⇄ 反転
                    </button>
                  </div>
                </>
              ) : (
                <div className="view-empty">
                  <div className="view-empty-icon">?</div>
                </div>
              )}
            </div>
          )
        })}
      </div>

      <button
        className="primary view-gen-all-btn"
        disabled={busy}
        onClick={() => onGenerate(hasViews)}
      >
        {generating ? '生成中...' : hasViews ? '🔄 再生成（別バリエーション）' : '🧭 4方向ビューを一括生成'}
      </button>

      {generating && (
        <div className="progress">
          <div className="progress-bar" style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
      )}
    </div>
  )
}
