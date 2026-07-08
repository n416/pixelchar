import { useState } from 'react'
import type { ActionAnim, Character } from '../types'
import { ACTION_PRESETS } from '../lib/prompts'
import { AnimationPreview } from './AnimationPreview'

interface Props {
  character: Character
  animations: ActionAnim[]
  busy: boolean
  progress: { current: number; total: number; jobProgress: number } | null
  onGenerate: (actionIds: string[], frames: number) => void
  onDeleteAnim: (id: string) => void
  onRerollFrame: (anim: ActionAnim, frameIndex: number) => void
  onEditFrame: (anim: ActionAnim, frameIndex: number) => void
  onFlipFrame: (anim: ActionAnim, frameIndex: number) => void
}

export function ActionPanel({
  character,
  animations,
  busy,
  progress,
  onGenerate,
  onDeleteAnim,
  onRerollFrame,
  onEditFrame,
  onFlipFrame,
}: Props) {
  const [selected, setSelected] = useState<Set<string>>(new Set(['walk']))
  const [frames, setFrames] = useState(8)

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <div className="panel">
      <h2>アクション生成 — {character.name}</h2>
      <div className="action-chips">
        {ACTION_PRESETS.map((a) => (
          <button
            key={a.id}
            className={`chip ${selected.has(a.id) ? 'chip-active' : ''}`}
            onClick={() => toggle(a.id)}
            disabled={busy}
          >
            {a.label}
          </button>
        ))}
      </div>
      {!character.views?.right && (
        <p className="hint">
          ⚠ 方向別ビューが未生成です。参照画像の向きが曖昧だと、コマごとに左右が反転することがあります。
          先に「方向別ビュー」を生成するのがおすすめです。
        </p>
      )}
      <div className="field-row">
        <label className="field">
          <span>フレーム数</span>
          <select value={frames} onChange={(e) => setFrames(Number(e.target.value))} disabled={busy}>
            <option value={8}>8</option>
            <option value={12}>12</option>
            <option value={16}>16</option>
          </select>
        </label>
        <button
          className="primary"
          disabled={busy || selected.size === 0}
          onClick={() => onGenerate([...selected], frames)}
        >
          {busy ? '生成中...' : '🎬 アクションを生成'}
        </button>
      </div>
      {busy && progress && (
        <div>
          <div className="progress">
            <div
              className="progress-bar"
              style={{
                width: `${Math.round(((progress.current + progress.jobProgress) / progress.total) * 100)}%`,
              }}
            />
          </div>
          <p className="hint">
            アクション {Math.min(progress.current + 1, progress.total)} / {progress.total} を生成中...（1アクション30〜60秒）
          </p>
        </div>
      )}
      <div className="anim-grid">
        {animations.map((anim) => (
          <AnimationPreview
            key={anim.id}
            anim={anim}
            busy={busy}
            onDelete={onDeleteAnim}
            onRerollFrame={(i) => onRerollFrame(anim, i)}
            onEditFrame={(i) => onEditFrame(anim, i)}
            onFlipFrame={(i) => onFlipFrame(anim, i)}
          />
        ))}
      </div>
      {animations.length === 0 && !busy && (
        <p className="hint">
          アクションを選んで「アクションを生成」を押すと、骨格(OpenPose)でポーズを指定しつつ
          IP-Adapterでキャラの見た目を保ったまま各コマを生成します。
        </p>
      )}
    </div>
  )
}
