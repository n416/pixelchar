import { useEffect, useState } from 'react'
import type { ActionAnim } from '../types'
import { downloadDataUrl, makeSpriteSheet } from '../lib/pixelate'

interface Props {
  anim: ActionAnim
  onDelete: (id: string) => void
}

export function AnimationPreview({ anim, onDelete }: Props) {
  const [frame, setFrame] = useState(0)
  const [fps, setFps] = useState(anim.fps)
  const [playing, setPlaying] = useState(true)

  useEffect(() => {
    if (!playing) return
    const timer = setInterval(() => setFrame((f) => (f + 1) % anim.frames.length), 1000 / fps)
    return () => clearInterval(timer)
  }, [playing, fps, anim.frames.length])

  const downloadSheet = async () => {
    const sheet = await makeSpriteSheet(anim.smallFrames)
    downloadDataUrl(sheet, `${anim.actionId}_spritesheet.png`)
  }

  return (
    <div className="anim-card">
      <div className="anim-header">
        <strong>{anim.actionLabel}</strong>
        <button className="icon-btn" onClick={() => onDelete(anim.id)} title="削除">
          🗑
        </button>
      </div>
      <img src={anim.frames[frame]} alt={anim.actionLabel} className="sprite anim-sprite" />
      <div className="anim-frames">
        {anim.frames.map((f, i) => (
          <img
            key={i}
            src={f}
            alt={`frame ${i + 1}`}
            className={`thumb ${i === frame ? 'thumb-active' : ''}`}
            onClick={() => {
              setPlaying(false)
              setFrame(i)
            }}
          />
        ))}
      </div>
      <div className="anim-controls">
        <button onClick={() => setPlaying((p) => !p)}>{playing ? '⏸' : '▶'}</button>
        <label>
          {fps}fps
          <input type="range" min={2} max={12} value={fps} onChange={(e) => setFps(Number(e.target.value))} />
        </label>
        <button onClick={downloadSheet} title="スプライトシートをダウンロード">
          ⬇ シート
        </button>
      </div>
    </div>
  )
}
