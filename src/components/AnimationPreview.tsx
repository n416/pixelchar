import { useEffect, useState } from 'react'
import type { ActionAnim } from '../types'
import { downloadDataUrl, makeSpriteSheet } from '../lib/pixelate'
import { downloadGif } from '../lib/gif'

interface Props {
  anim: ActionAnim
  busy: boolean
  onDelete: (id: string) => void
  onRerollFrame: (frameIndex: number) => void
  onEditFrame: (frameIndex: number) => void
  onFlipFrame: (frameIndex: number) => void
}

export function AnimationPreview({ anim, busy, onDelete, onRerollFrame, onEditFrame, onFlipFrame }: Props) {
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

  const handleDownloadGif = async () => {
    await downloadGif(anim.smallFrames, fps, `${anim.actionId}.gif`)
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
          <div key={i} className="thumb-wrap">
            <img
              src={f}
              alt={`frame ${i + 1}`}
              className={`thumb ${i === frame ? 'thumb-active' : ''}`}
              onClick={() => {
                setPlaying(false)
                setFrame(i)
              }}
            />
            {/* コマ単位リロール: 向きがおかしいコマなどを個別に引き直す */}
            <button
              className="thumb-reroll"
              disabled={busy}
              title="このコマだけ再生成します（向きがおかしい時などに）"
              onClick={() => onRerollFrame(i)}
            >
              🔄
            </button>
            {/* コマ単位の左右反転: 反転して生成されたコマを1クリックで直す */}
            <button
              className="thumb-flip"
              disabled={busy}
              title="左右反転します（反転して生成されたコマを直す用）"
              onClick={() => onFlipFrame(i)}
            >
              ⇄
            </button>
          </div>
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
        <button onClick={handleDownloadGif} title="アニメーションGIFをダウンロード">
          ⬇ GIF
        </button>
        <button onClick={() => onEditFrame(frame)} title="表示中のコマをドット単位で編集します">
          ✏️ 編集
        </button>
      </div>
    </div>
  )
}
