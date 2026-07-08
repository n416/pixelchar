// 手持ち画像(mecのスプライトシート等)をpixelateの入力に渡せる形へ正規化するユーティリティ。
// SD生成を経由しないインポート経路専用。ファイル読み込み・シート分割・512px化のみを担当し、
// ピクセル化やパレットロックの判断は lib/importImages.ts に任せる。

import { loadImage } from './pixelate'

export interface SheetGrid {
  cols: number
  rows: number
}

// mecの命名規則: sprite_{アニメ名}_{列}x{行}_{セルpx}.png
const SHEET_NAME_RE = /_(\d+)x(\d+)_(\d+)\.png$/i

/** ファイル名が mec のシート命名パターンにマッチすれば列数/行数を返す。マッチしなければ null */
export function parseSheetFilename(filename: string): SheetGrid | null {
  const m = SHEET_NAME_RE.exec(filename)
  if (!m) return null
  const cols = Number(m[1])
  const rows = Number(m[2])
  if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 1 || rows < 1) return null
  return { cols, rows }
}

/** ファイル名から拡張子・mecのシート命名サフィックス・sprite_接頭辞を除いた表示用の名前を作る */
export function baseNameFromFile(filename: string): string {
  let name = filename.replace(/\.[^.]+$/, '')
  name = name.replace(/_\d+x\d+_\d+$/i, '')
  name = name.replace(/^sprite_/i, '')
  return name || 'imported'
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error ?? new Error(`ファイルの読み込みに失敗しました: ${file.name}`))
    reader.readAsDataURL(file)
  })
}

/**
 * 元セル(任意サイズ)を512x512キャンバスへ正規化する。既存の pixelate() が
 * 512px入力を前提にしているため、mec以外の入力(非正方セルや連番PNG)でも
 * 同じ前提に合わせる。はみ出す余白はセル左上ピクセルの色(=背景色)で埋め、
 * 背景フラッドフィルの基準色を保つ。
 */
function cropCellTo512(img: HTMLImageElement, sx: number, sy: number, sw: number, sh: number): string {
  const cellCanvas = document.createElement('canvas')
  cellCanvas.width = Math.max(1, Math.round(sw))
  cellCanvas.height = Math.max(1, Math.round(sh))
  const cctx = cellCanvas.getContext('2d')!
  cctx.imageSmoothingEnabled = false
  cctx.drawImage(img, sx, sy, sw, sh, 0, 0, cellCanvas.width, cellCanvas.height)
  const corner = cctx.getImageData(0, 0, 1, 1).data
  const bg = `rgb(${corner[0]}, ${corner[1]}, ${corner[2]})`

  const out = document.createElement('canvas')
  out.width = 512
  out.height = 512
  const octx = out.getContext('2d')!
  octx.imageSmoothingEnabled = false
  octx.fillStyle = bg
  octx.fillRect(0, 0, 512, 512)
  // 512x512正方(mecの標準セル)ならそのまま拡大縮小、非正方なら背景色の余白で
  // アスペクト比を保って中央に収める
  const scale = Math.min(512 / cellCanvas.width, 512 / cellCanvas.height)
  const dw = cellCanvas.width * scale
  const dh = cellCanvas.height * scale
  octx.drawImage(cellCanvas, (512 - dw) / 2, (512 - dh) / 2, dw, dh)
  return out.toDataURL('image/png')
}

/** 単一画像全体を512x512へ正規化する(連番コマ用) */
export async function normalizeTo512(dataUrl: string): Promise<string> {
  const img = await loadImage(dataUrl)
  return cropCellTo512(img, 0, 0, img.width, img.height)
}

/**
 * スプライトシートを行優先(row-major: 行0列0, 行0列1, ..., 行1列0, ...)で
 * cols×rows個のセルに分割し、各セルを512x512へ正規化して返す。
 */
export async function sliceSheet(dataUrl: string, cols: number, rows: number): Promise<string[]> {
  if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 1 || rows < 1) {
    throw new Error('列数・行数は1以上の整数で指定してください')
  }
  const img = await loadImage(dataUrl)
  if (img.width < cols || img.height < rows) {
    throw new Error(
      `画像サイズ(${img.width}x${img.height})に対して列数×行数(${cols}x${rows})が大きすぎます`,
    )
  }
  const cellW = img.width / cols
  const cellH = img.height / rows
  const cells: string[] = []
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      cells.push(cropCellTo512(img, c * cellW, r * cellH, cellW, cellH))
    }
  }
  return cells
}
