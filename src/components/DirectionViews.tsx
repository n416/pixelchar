// 方向別ビュー管理パネル。
// キャラクター選択後に表示し、各方向の参照画像を生成・確認・再生成できるUI。

import { useState } from 'react'
import type { Character, Direction, DirectionView } from '../types'
import { CORE_DIRECTIONS } from '../types'
import { DIRECTION_LABELS } from '../lib/prompts'
import type { ViewGenProgress } from '../lib/views'

interface Props {
  character: Character
  busy: boolean
  progress: ViewGenProgress | null
  onGenerateViews: (directions: Direction[]) => void
  onGenerateSingleView: (direction: Direction) => void
}

// 3方向を表示する順序と配置
const VIEW_LAYOUT: { direction: Direction; label: string }[] = CORE_DIRECTIONS.map((d) => ({
  direction: d,
  label: DIRECTION_LABELS[d],
}))

function ViewCard({
  direction,
  label,
  view,
  busy,
  isGenerating,
  onGenerate,
}: {
  direction: Direction
  label: string
  view: DirectionView | undefined
  busy: boolean
  isGenerating: boolean
  onGenerate: () => void
}) {
  return (
    <div className={`view-card ${isGenerating ? 'view-card-generating' : ''}`}>
      <div className="view-card-header">
        <span className="view-card-label">{label}</span>
        <span className="view-card-dir">{direction}</span>
      </div>
      {view ? (
        <>
          <img src={view.pixel} alt={label} className="sprite view-sprite" />
          <button
            className="view-card-btn"
            onClick={onGenerate}
            disabled={busy}
            title="この方向の参照画像を再生成する"
          >
            🔄 再生成
          </button>
        </>
      ) : (
        <div className="view-empty">
          <div className="view-empty-icon">?</div>
          <button
            className="view-card-btn view-card-btn-gen"
            onClick={onGenerate}
            disabled={busy}
          >
            ✨ 生成
          </button>
        </div>
      )}
    </div>
  )
}

export function DirectionViews({ character, busy, progress, onGenerateViews, onGenerateSingleView }: Props) {
  const [expanded, setExpanded] = useState(true)
  const views = character.views ?? {}

  // 未生成の方向を抽出
  const missingDirs = CORE_DIRECTIONS.filter((d) => !views[d])
  const hasAllCore = missingDirs.length === 0
  const hasAnyView = Object.keys(views).length > 0

  return (
    <div className="panel direction-panel">
      <h2
        className="direction-panel-title"
        onClick={() => setExpanded((p) => !p)}
      >
        方向別ビュー
        {hasAllCore && <span className="view-status-ok">✓ 準備完了</span>}
        {!hasAllCore && hasAnyView && (
          <span className="view-status-partial">
            {Object.keys(views).length}/{CORE_DIRECTIONS.length}
          </span>
        )}
        <span className="view-expand-icon">{expanded ? '▾' : '▸'}</span>
      </h2>

      {expanded && (
        <>
          <p className="hint">
            アクション生成の品質向上のため、各方向の参照画像を生成してください。
            非対称なキャラは反転不可のため、方向ごとにネイティブ生成します。
          </p>

          <div className="view-grid">
            {VIEW_LAYOUT.map(({ direction, label }) => (
              <ViewCard
                key={direction}
                direction={direction}
                label={label}
                view={views[direction]}
                busy={busy}
                isGenerating={progress?.direction === direction}
                onGenerate={() => onGenerateSingleView(direction)}
              />
            ))}
          </div>

          {!hasAllCore && (
            <button
              className="primary view-gen-all-btn"
              disabled={busy}
              onClick={() => onGenerateViews(missingDirs)}
            >
              {busy
                ? `生成中... (${progress ? `${progress.current}/${progress.total}` : '...'})`
                : `🎯 未生成をまとめて生成 (${missingDirs.length}方向)`}
            </button>
          )}

          {busy && progress && (
            <div className="progress">
              <div
                className="progress-bar"
                data-width={Math.round((progress.current / progress.total) * 100)}
              />
            </div>
          )}
        </>
      )}
    </div>
  )
}
