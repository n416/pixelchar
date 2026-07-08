// 候補グリッド + 等倍/2倍プレビュー。
// ピクセルアートは整数倍でのみ鮮明なので、image-rendering: pixelated + 正確なpx指定。

import { useState } from 'react'
import type { Candidate } from '../types'

interface Props {
  candidates: Candidate[]
  gridSize: number
  onSave: (c: Candidate) => void
}

export function CandidateGrid({ candidates, gridSize, onSave }: Props) {
  // 選択中の候補インデックス（プレビュー用）
  const [previewIdx, setPreviewIdx] = useState<number | null>(null)
  const preview = previewIdx !== null ? candidates[previewIdx] : null

  if (candidates.length === 0) return null
  return (
    <div className="panel">
      <h2>生成結果 — 保存するキャラを選んでください</h2>
      <div className="candidate-grid">
        {candidates.map((c, i) => (
          <div key={i} className="candidate">
            <img
              src={c.pixel}
              alt={`候補 ${i + 1}`}
              className="sprite"
              onClick={() => setPreviewIdx(previewIdx === i ? null : i)}
            />
            <button onClick={() => onSave(c)}>💾 保存</button>
          </div>
        ))}
      </div>

      {preview && (
        <div className="preview-panel">
          <h3>プレビュー（候補 {previewIdx! + 1}）</h3>
          <div className="preview-sizes">
            <div className="preview-item">
              <span className="preview-label">等倍 ({gridSize}×{gridSize})</span>
              <img
                src={preview.small}
                alt="等倍"
                className="preview-img"
                width={gridSize}
                height={gridSize}
              />
            </div>
            <div className="preview-item">
              <span className="preview-label">2倍 ({gridSize * 2}×{gridSize * 2})</span>
              <img
                src={preview.small}
                alt="2倍"
                className="preview-img"
                width={gridSize * 2}
                height={gridSize * 2}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
