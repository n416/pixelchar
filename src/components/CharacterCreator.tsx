import { useState } from 'react'
import type { GenSettings } from '../types'

const EXAMPLES = [
  'brave knight with red armor and sword',
  'cute wizard girl with purple robe and staff',
  'green slime monster',
  'skeleton warrior with axe',
  'ninja in black outfit',
]

interface Props {
  busy: boolean
  progress: number
  onGenerate: (description: string, settings: GenSettings) => void
}

export function CharacterCreator({ busy, progress, onGenerate }: Props) {
  const [description, setDescription] = useState(EXAMPLES[0])
  const [gridSize, setGridSize] = useState(64)
  const [paletteSize, setPaletteSize] = useState(16)
  const [steps, setSteps] = useState(28)
  const [cfgScale, setCfgScale] = useState(7)
  const [seed, setSeed] = useState(-1)
  const [batchSize, setBatchSize] = useState(4)

  const submit = () => {
    if (!description.trim() || busy) return
    onGenerate(description, { steps, cfgScale, seed, gridSize, paletteSize, batchSize })
  }

  return (
    <div className="panel">
      <h2>キャラクター生成</h2>
      <label className="field">
        <span>キャラクターの説明（英語推奨）</span>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={3}
          placeholder="例: brave knight with red armor"
        />
      </label>
      <div className="examples">
        {EXAMPLES.map((ex) => (
          <button key={ex} className="chip" onClick={() => setDescription(ex)} disabled={busy}>
            {ex.split(' ').slice(0, 3).join(' ')}
          </button>
        ))}
      </div>

      <div className="field-row">
        <label className="field">
          <span>ドット解像度</span>
          <select value={gridSize} onChange={(e) => setGridSize(Number(e.target.value))}>
            <option value={32}>32×32</option>
            <option value={48}>48×48</option>
            <option value={64}>64×64</option>
            <option value={96}>96×96</option>
            <option value={128}>128×128</option>
          </select>
        </label>
        <label className="field">
          <span>色数</span>
          <select value={paletteSize} onChange={(e) => setPaletteSize(Number(e.target.value))}>
            <option value={8}>8色</option>
            <option value={16}>16色</option>
            <option value={32}>32色</option>
            <option value={0}>制限なし</option>
          </select>
        </label>
        <label className="field">
          <span>候補数</span>
          <select value={batchSize} onChange={(e) => setBatchSize(Number(e.target.value))}>
            <option value={1}>1枚</option>
            <option value={2}>2枚</option>
            <option value={4}>4枚</option>
          </select>
        </label>
      </div>

      <details className="advanced">
        <summary>詳細設定</summary>
        <div className="field-row">
          <label className="field">
            <span>ステップ数: {steps}</span>
            <input type="range" min={10} max={50} value={steps} onChange={(e) => setSteps(Number(e.target.value))} />
          </label>
          <label className="field">
            <span>CFGスケール: {cfgScale}</span>
            <input
              type="range"
              min={1}
              max={15}
              step={0.5}
              value={cfgScale}
              onChange={(e) => setCfgScale(Number(e.target.value))}
            />
          </label>
          <label className="field">
            <span>シード（-1でランダム）</span>
            <input type="number" value={seed} onChange={(e) => setSeed(Number(e.target.value))} />
          </label>
        </div>
      </details>

      <button className="primary" onClick={submit} disabled={busy || !description.trim()}>
        {busy ? '生成中...' : '✨ 生成する'}
      </button>
      {busy && (
        <div className="progress">
          <div className="progress-bar" style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
      )}
    </div>
  )
}
