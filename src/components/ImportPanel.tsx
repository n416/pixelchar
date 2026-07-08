// 手持ち画像(mecの3Dレンダリング由来スプライトシート等)の取り込みパネル。
// SD WebUIが起動していなくても完結する。単一PNG=スプライトシート(列=コマ/行=方向)、
// 複数PNG選択=連番コマの1本のアニメーション、として扱う。

import { useCallback, useEffect, useState } from 'react'
import { importSequence, importSpriteSheet, type ImportResult } from '../lib/importImages'
import { baseNameFromFile, fileToDataUrl, normalizeTo512, parseSheetFilename, sliceSheet } from '../lib/sheetSlicer'

interface Props {
  onImport: (result: ImportResult) => Promise<void>
  onError: (message: string) => void
}

type Mode = 'sheet' | 'sequence' | null

// mec (3Dメカエディタ) の起動URL。mecは静的ファイルなので http-server 等で配信しておく
// (例: npx http-server <mecディレクトリ> -p 8321)。localStorage の mecUrl で上書き可能。
const MEC_URL = localStorage.getItem('mecUrl') ?? 'http://localhost:8321/index.html'

// mecからpostMessageで届くスプライトシート
interface MecSheetMessage {
  type: 'mec-sprite-sheet'
  dataUrl: string
  cols: number
  rows: number
  name: string
}

function isMecSheetMessage(data: unknown): data is MecSheetMessage {
  if (typeof data !== 'object' || data === null) return false
  const d = data as Record<string, unknown>
  return (
    d.type === 'mec-sprite-sheet' &&
    typeof d.dataUrl === 'string' &&
    d.dataUrl.startsWith('data:image/png') &&
    typeof d.cols === 'number' &&
    d.cols >= 1 &&
    typeof d.rows === 'number' &&
    d.rows >= 1
  )
}

export function ImportPanel({ onImport, onError }: Props) {
  const [mode, setMode] = useState<Mode>(null)
  const [sheetDataUrl, setSheetDataUrl] = useState('')
  const [sequenceUrls, setSequenceUrls] = useState<string[]>([])
  const [cols, setCols] = useState(1)
  const [rows, setRows] = useState(1)
  const [autoDetected, setAutoDetected] = useState(false)
  const [name, setName] = useState('')
  const [gridSize, setGridSize] = useState(64)
  const [paletteSize, setPaletteSize] = useState(16)
  const [previewCells, setPreviewCells] = useState<string[]>([])
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // シート分割 or 連番の512px正規化プレビューを、入力が変わるたびに再計算する
  useEffect(() => {
    let cancelled = false
    async function run() {
      if (mode === 'sheet') {
        if (!sheetDataUrl) {
          setPreviewCells([])
          return
        }
        try {
          const cells = await sliceSheet(sheetDataUrl, cols, rows)
          if (!cancelled) {
            setPreviewCells(cells)
            setPreviewError(null)
          }
        } catch (e) {
          if (!cancelled) {
            setPreviewCells([])
            setPreviewError(e instanceof Error ? e.message : String(e))
          }
        }
      } else if (mode === 'sequence') {
        if (sequenceUrls.length === 0) {
          setPreviewCells([])
          return
        }
        try {
          const cells = await Promise.all(sequenceUrls.map(normalizeTo512))
          if (!cancelled) {
            setPreviewCells(cells)
            setPreviewError(null)
          }
        } catch (e) {
          if (!cancelled) {
            setPreviewCells([])
            setPreviewError(e instanceof Error ? e.message : String(e))
          }
        }
      } else {
        setPreviewCells([])
      }
    }
    run()
    return () => {
      cancelled = true
    }
  }, [mode, sheetDataUrl, sequenceUrls, cols, rows])

  // mecタブからのスプライトシート受信。届いたら既存のシート取り込みフローに流し込み、
  // ユーザーは解像度/色数を確認して「取り込む」を押すだけにする
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(e.origin)) return
      if (!isMecSheetMessage(e.data)) return
      setMode('sheet')
      setSheetDataUrl(e.data.dataUrl)
      setSequenceUrls([])
      setCols(Math.round(e.data.cols))
      setRows(Math.round(e.data.rows))
      setAutoDetected(false) // 「ファイル名から検出」ヒントはファイル経由の時だけ出す
      setName(e.data.name || 'mec')
      window.focus()
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  const handleOpenMec = useCallback(() => {
    const url = `${MEC_URL}?handoff=${encodeURIComponent(window.location.origin)}`
    const win = window.open(url, 'mec-editor')
    if (!win) onError('mecを開けませんでした。ポップアップがブロックされていないか確認してください。')
  }, [onError])

  const handleFiles = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(e.target.files ?? [])
      e.target.value = '' // 同じファイルを選び直せるようにリセット
      if (files.length === 0) return
      const nonImage = files.find((f) => !f.type.startsWith('image/'))
      if (nonImage) {
        onError(`画像ファイルではありません: ${nonImage.name}`)
        return
      }
      try {
        if (files.length === 1) {
          const file = files[0]
          const parsed = parseSheetFilename(file.name)
          const dataUrl = await fileToDataUrl(file)
          setMode('sheet')
          setSheetDataUrl(dataUrl)
          setSequenceUrls([])
          setCols(parsed?.cols ?? 1)
          setRows(parsed?.rows ?? 1)
          setAutoDetected(parsed !== null)
          setName(baseNameFromFile(file.name))
        } else {
          const sorted = [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
          const urls = await Promise.all(sorted.map(fileToDataUrl))
          setMode('sequence')
          setSequenceUrls(urls)
          setSheetDataUrl('')
          setAutoDetected(false)
          setName(baseNameFromFile(sorted[0].name))
        }
      } catch (err) {
        onError(err instanceof Error ? err.message : String(err))
      }
    },
    [onError],
  )

  const handleImportClick = useCallback(async () => {
    if (previewCells.length === 0 || busy) return
    setBusy(true)
    try {
      const result: ImportResult =
        mode === 'sheet'
          ? await importSpriteSheet(previewCells, cols, rows, name.trim() || 'imported', gridSize, paletteSize)
          : await importSequence(previewCells, name.trim() || 'imported', gridSize, paletteSize)
      await onImport(result)
      // 取り込み成功後はパネルをリセットして次の取り込みに備える
      setMode(null)
      setSheetDataUrl('')
      setSequenceUrls([])
      setPreviewCells([])
      setName('')
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }, [previewCells, busy, mode, cols, rows, name, gridSize, paletteSize, onImport, onError])

  return (
    <div className="panel">
      <h2>画像から取り込み</h2>
      <p className="hint">
        SD不要でPNGを直接取り込みます。単一のスプライトシートなら行(mecの方向)ごとに別々のアニメーションとして、
        複数PNG選択なら連番コマとして1本のアニメーションで取り込みます。
      </p>
      <button className="primary" onClick={handleOpenMec}>
        🤖 mecで自動生成（3D）
      </button>
      <p className="hint">
        3Dエディタmecを開き、機体のAI生成→自動ポーズ→「pixelcharへ送る」で、シートがこのパネルに直接届きます。
      </p>
      <label className="field">
        <span>PNGファイル（単一=シート／複数選択=連番コマ）</span>
        <input type="file" accept="image/png,image/*" multiple onChange={handleFiles} />
      </label>

      {mode === 'sheet' && (
        <div className="field-row">
          <label className="field">
            <span>列数（コマ数）</span>
            <input
              type="number"
              min={1}
              value={cols}
              onChange={(e) => setCols(Math.max(1, Math.round(Number(e.target.value)) || 1))}
              className="grid-size-input"
            />
          </label>
          <label className="field">
            <span>行数（方向数）</span>
            <input
              type="number"
              min={1}
              value={rows}
              onChange={(e) => setRows(Math.max(1, Math.round(Number(e.target.value)) || 1))}
              className="grid-size-input"
            />
          </label>
          {autoDetected && <p className="hint">ファイル名から列数/行数を自動検出しました</p>}
        </div>
      )}

      {mode === 'sequence' && <p className="hint">{sequenceUrls.length}枚のコマをファイル名順に読み込みました。</p>}

      {previewError && <p className="hint import-error">⚠ {previewError}</p>}

      {previewCells.length > 0 && (
        <div
          className="import-preview-grid"
          style={mode === 'sheet' ? { gridTemplateColumns: `repeat(${cols}, 1fr)` } : undefined}
        >
          {previewCells.map((cell, i) => (
            <img key={i} src={cell} alt={`セル${i + 1}`} className="import-thumb" />
          ))}
        </div>
      )}

      {previewCells.length > 0 && (
        <>
          <label className="field">
            <span>キャラクター名</span>
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="imported" />
          </label>
          <div className="field-row">
            <label className="field">
              <span>ドット解像度</span>
              <input
                type="number"
                min={16}
                max={512}
                step={1}
                value={gridSize}
                onChange={(e) => {
                  const v = Number(e.target.value)
                  if (v >= 16 && v <= 512) setGridSize(v)
                }}
                className="grid-size-input"
              />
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
          </div>
          <button className="primary" onClick={handleImportClick} disabled={busy}>
            {busy ? '取り込み中...' : '📥 取り込む'}
          </button>
        </>
      )}
    </div>
  )
}
