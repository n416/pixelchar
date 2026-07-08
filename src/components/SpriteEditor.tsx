// スプライト編集モーダル: ドット単位で「消す」「復元する」編集を行う共通コンポーネント。
// キャラ本体・方向ビュー・アクションフレームのいずれからも同じUIで呼び出せるよう、
// 呼び出し側は small(現在の絵、透過あり)と smallFull(透過前の完全版、あれば)だけを渡す。
// 復元系ツールは smallFull が無い場合(旧データ)は無効化される。

import { useEffect, useRef, useState } from 'react'
import { loadImage } from '../lib/pixelate'

interface Props {
  title: string
  small: string // 現在の編集対象 (ネイティブ解像度、透過あり)
  smallFull?: string // 透過前の完全版 (無ければ復元ツールを無効化)
  onSave: (result: { small: string; display: string }) => void
  onCancel: () => void
}

type Tool = 'dotErase' | 'regionErase' | 'dotRestore' | 'regionRestore'

const DISPLAY_SIZE = 512

/** 画像をImageDataとして読み込む (サイズはimgのnaturalサイズ) */
async function toImageData(dataUrl: string): Promise<ImageData> {
  const img = await loadImage(dataUrl)
  const canvas = document.createElement('canvas')
  canvas.width = img.width
  canvas.height = img.height
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(img, 0, 0)
  return ctx.getImageData(0, 0, img.width, img.height)
}

/** target上で(startX, startY)と完全一致する色の連結領域(4近傍)のピクセルインデックス配列を返す */
function floodRegion(target: ImageData, startX: number, startY: number): number[] {
  const w = target.width
  const h = target.height
  const d = target.data
  const startIdx = startY * w + startX
  const sb = startIdx * 4
  const tr = d[sb]
  const tg = d[sb + 1]
  const tb = d[sb + 2]
  const ta = d[sb + 3]
  const matches = (p: number) => {
    const b = p * 4
    return d[b] === tr && d[b + 1] === tg && d[b + 2] === tb && d[b + 3] === ta
  }
  const visited = new Uint8Array(w * h)
  visited[startIdx] = 1
  const stack = [startIdx]
  const region: number[] = []
  while (stack.length > 0) {
    const p = stack.pop()!
    region.push(p)
    const px = p % w
    const py = (p / w) | 0
    const neighbors = [px > 0 ? p - 1 : -1, px < w - 1 ? p + 1 : -1, py > 0 ? p - w : -1, py < h - 1 ? p + w : -1]
    for (const n of neighbors) {
      if (n < 0 || visited[n]) continue
      if (!matches(n)) continue
      visited[n] = 1
      stack.push(n)
    }
  }
  return region
}

const UNDO_LIMIT = 50 // アンドゥ履歴の上限件数

export function SpriteEditor({ title, small, smallFull, onSave, onCancel }: Props) {
  const [tool, setTool] = useState<Tool>('dotErase')
  const [gridSize, setGridSize] = useState(0)
  const [ready, setReady] = useState(false)
  const [canUndo, setCanUndo] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const dataRef = useRef<ImageData | null>(null) // 現在の編集状態
  const initialDataRef = useRef<ImageData | null>(null) // 「全て戻す」用の初期状態
  const fullDataRef = useRef<ImageData | null>(null) // 復元元 (smallFull)。無ければnull
  const drawingRef = useRef(false)
  const undoStackRef = useRef<ImageData[]>([]) // アンドゥ履歴 (操作単位のImageDataスナップショット)

  // 現在のImageDataを表示用canvasへ最近傍拡大で描画する
  const redraw = () => {
    const canvas = canvasRef.current
    const data = dataRef.current
    if (!canvas || !data) return
    const native = document.createElement('canvas')
    native.width = data.width
    native.height = data.height
    native.getContext('2d')!.putImageData(data, 0, 0)
    const ctx = canvas.getContext('2d')!
    ctx.imageSmoothingEnabled = false
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(native, 0, 0, canvas.width, canvas.height)
  }

  // small (と smallFull があれば) を読み込んで編集用ImageDataを初期化する
  useEffect(() => {
    let cancelled = false
    setReady(false)
    Promise.all([toImageData(small), smallFull ? toImageData(smallFull) : Promise.resolve(null)]).then(
      ([data, fullData]) => {
        if (cancelled) return
        dataRef.current = data
        initialDataRef.current = new ImageData(new Uint8ClampedArray(data.data), data.width, data.height)
        fullDataRef.current = fullData
        undoStackRef.current = [] // 画像の読み込み直後はアンドゥ履歴をリセットする
        setCanUndo(false)
        setGridSize(data.width)
        setReady(true)
        redraw()
      },
    )
    return () => {
      cancelled = true
    }
  }, [small, smallFull])

  // 現在のImageDataのスナップショットをアンドゥ履歴に積む (操作開始前に呼ぶこと)
  const pushHistory = () => {
    const data = dataRef.current
    if (!data) return
    undoStackRef.current.push(new ImageData(new Uint8ClampedArray(data.data), data.width, data.height))
    if (undoStackRef.current.length > UNDO_LIMIT) {
      undoStackRef.current.shift() // 上限を超えたら古いものから破棄
    }
    setCanUndo(true)
  }

  const setPixel = (data: ImageData, x: number, y: number, r: number, g: number, b: number, a: number) => {
    const i = (y * data.width + x) * 4
    data.data[i] = r
    data.data[i + 1] = g
    data.data[i + 2] = b
    data.data[i + 3] = a
  }

  // (gx, gy) に対して現在選択中のツールを適用する
  const applyTool = (gx: number, gy: number) => {
    const data = dataRef.current
    if (!data) return
    const w = data.width
    if (gx < 0 || gx >= w || gy < 0 || gy >= data.height) return

    if (tool === 'dotErase') {
      setPixel(data, gx, gy, 0, 0, 0, 0)
    } else if (tool === 'regionErase') {
      const idx = gy * w + gx
      if (data.data[idx * 4 + 3] === 0) return // 既に透明なら対象外
      for (const p of floodRegion(data, gx, gy)) {
        data.data[p * 4 + 3] = 0
      }
    } else if (tool === 'dotRestore') {
      const full = fullDataRef.current
      if (!full) return
      const i = (gy * w + gx) * 4
      setPixel(data, gx, gy, full.data[i], full.data[i + 1], full.data[i + 2], 255)
    } else if (tool === 'regionRestore') {
      const full = fullDataRef.current
      if (!full) return
      for (const p of floodRegion(full, gx, gy)) {
        const b = p * 4
        data.data[b] = full.data[b]
        data.data[b + 1] = full.data[b + 1]
        data.data[b + 2] = full.data[b + 2]
        data.data[b + 3] = 255
      }
    }
    redraw()
  }

  const toGrid = (e: React.MouseEvent<HTMLCanvasElement>): [number, number] | null => {
    const canvas = canvasRef.current
    if (!canvas || !gridSize) return null
    const rect = canvas.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return null
    const relX = (e.clientX - rect.left) / rect.width
    const relY = (e.clientY - rect.top) / rect.height
    const gx = Math.min(gridSize - 1, Math.max(0, Math.floor(relX * gridSize)))
    const gy = Math.min(gridSize - 1, Math.max(0, Math.floor(relY * gridSize)))
    return [gx, gy]
  }

  const isDotTool = tool === 'dotErase' || tool === 'dotRestore'

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const pos = toGrid(e)
    if (!pos) return
    // ドット系はストローク開始時点、領域系は1クリックごとに履歴を積む(このmousedownが1操作の開始)
    pushHistory()
    applyTool(pos[0], pos[1])
    if (isDotTool) drawingRef.current = true
  }
  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return
    const pos = toGrid(e)
    if (!pos) return
    applyTool(pos[0], pos[1])
  }
  const stopDrawing = () => {
    drawingRef.current = false
  }

  const handleRevertAll = () => {
    const initial = initialDataRef.current
    if (!initial) return
    pushHistory() // 「全て戻す」自体も1操作としてアンドゥ可能にする
    dataRef.current = new ImageData(new Uint8ClampedArray(initial.data), initial.width, initial.height)
    redraw()
  }

  // 履歴を1つ戻す (アンドゥ)
  const handleUndo = () => {
    const prev = undoStackRef.current.pop()
    if (!prev) return
    dataRef.current = prev
    redraw()
    setCanUndo(undoStackRef.current.length > 0)
  }

  // モーダル表示中は Ctrl+Z (Mac: Cmd+Z) でアンドゥできるようにする
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        handleUndo()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [])

  const handleSave = () => {
    const data = dataRef.current
    if (!data) return
    const native = document.createElement('canvas')
    native.width = data.width
    native.height = data.height
    native.getContext('2d')!.putImageData(data, 0, 0)
    const displayCanvas = document.createElement('canvas')
    displayCanvas.width = DISPLAY_SIZE
    displayCanvas.height = DISPLAY_SIZE
    const dctx = displayCanvas.getContext('2d')!
    dctx.imageSmoothingEnabled = false
    dctx.drawImage(native, 0, 0, DISPLAY_SIZE, DISPLAY_SIZE)
    onSave({ small: native.toDataURL('image/png'), display: displayCanvas.toDataURL('image/png') })
  }

  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div className="modal-dialog editor-dialog" onClick={(e) => e.stopPropagation()}>
        <h3>{title}</h3>
        <div className="editor-toolbar">
          <button
            className={`editor-tool-btn ${tool === 'dotErase' ? 'editor-tool-btn-active' : ''}`}
            onClick={() => setTool('dotErase')}
            title="クリック/ドラッグで1ドットずつ消します"
          >
            ✂ ドット消し
          </button>
          <button
            className={`editor-tool-btn ${tool === 'regionErase' ? 'editor-tool-btn-active' : ''}`}
            onClick={() => setTool('regionErase')}
            title="クリックした色と同じ連結領域をまとめて消します"
          >
            ✂ 領域消し
          </button>
          <button
            className={`editor-tool-btn ${tool === 'dotRestore' ? 'editor-tool-btn-active' : ''}`}
            onClick={() => setTool('dotRestore')}
            disabled={!smallFull}
            title="クリック/ドラッグで1ドットずつ元の色に戻します"
          >
            🖌 ドット復元
          </button>
          <button
            className={`editor-tool-btn ${tool === 'regionRestore' ? 'editor-tool-btn-active' : ''}`}
            onClick={() => setTool('regionRestore')}
            disabled={!smallFull}
            title="元画像でクリック位置と同色の連結領域をまとめて復元します"
          >
            🖌 領域復元
          </button>
          <button onClick={handleUndo} disabled={!canUndo} title="直前の操作を1つ取り消します (Ctrl+Z / Cmd+Z)">
            ↩ アンドゥ
          </button>
          <button onClick={handleRevertAll} title="編集前の状態に戻します">
            ⏮ 全て戻す
          </button>
        </div>
        {!smallFull && (
          <p className="hint editor-hint">
            この画像は復元元がありません(再生成すると使えます)。復元ツールは無効化されています。
          </p>
        )}
        <canvas
          ref={canvasRef}
          className="editor-canvas"
          width={DISPLAY_SIZE}
          height={DISPLAY_SIZE}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={stopDrawing}
          onMouseLeave={stopDrawing}
        />
        <div className="modal-actions">
          <button onClick={onCancel}>キャンセル</button>
          <button className="primary modal-confirm" onClick={handleSave} disabled={!ready}>
            💾 保存
          </button>
        </div>
      </div>
    </div>
  )
}
