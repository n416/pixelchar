// GIF89a アニメーションエンコーダ (自前実装)。
// ピクセルアート用途に特化: 色数が少ない(≤256色)前提でLZW圧縮を行う。
// 外部ライブラリ不要。smallFrames (ネイティブ解像度 64x64等) をそのままエンコードする。

import { loadImage } from './pixelate'

// ---------------------------------------------------------------------------
// 型定義
// ---------------------------------------------------------------------------

interface GifPalette {
  colors: [number, number, number][] // RGB値の配列
  transparentIndex: number           // 透明色のインデックス (-1 = 透明なし)
  size: number                       // パレットサイズ (2の累乗に切り上げ)
  bitsPerPixel: number               // log2(size)
}

// ---------------------------------------------------------------------------
// ユーティリティ: バイト列書き込みヘルパー
// ---------------------------------------------------------------------------

/** リトルエンディアン16bit整数を書き込む */
function writeLE16(buf: number[], value: number): void {
  buf.push(value & 0xff, (value >> 8) & 0xff)
}

// ---------------------------------------------------------------------------
// パレット構築
// ---------------------------------------------------------------------------

/**
 * 全フレームから共通グローバルパレットを構築する。
 * 透明ピクセル(alpha < 128)がある場合、パレットの末尾に透明色エントリを追加する。
 */
function buildPalette(frames: ImageData[]): GifPalette {
  const colorMap = new Map<number, number>() // RGB key → index
  let hasTransparent = false

  for (const frame of frames) {
    const d = frame.data
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 128) {
        hasTransparent = true
        continue
      }
      const key = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2]
      if (!colorMap.has(key)) {
        // 最大255色(透明用に1枠確保)
        if (colorMap.size >= (hasTransparent ? 255 : 256)) continue
        colorMap.set(key, colorMap.size)
      }
    }
  }

  const colors: [number, number, number][] = []
  for (const [key] of colorMap) {
    colors.push([(key >> 16) & 0xff, (key >> 8) & 0xff, key & 0xff])
  }

  let transparentIndex = -1
  if (hasTransparent) {
    transparentIndex = colors.length
    colors.push([0, 0, 0]) // 透明色エントリ(実際の色は無関係)
  }

  // パレットサイズを2の累乗に切り上げ (GIF仕様: 2, 4, 8, 16, 32, 64, 128, 256)
  let bitsPerPixel = 2 // 最小2bit
  while ((1 << bitsPerPixel) < colors.length) bitsPerPixel++
  const size = 1 << bitsPerPixel

  // パレットを2の累乗まで黒で埋める
  while (colors.length < size) {
    colors.push([0, 0, 0])
  }

  return { colors, transparentIndex, size, bitsPerPixel }
}

// ---------------------------------------------------------------------------
// LZW 圧縮
// ---------------------------------------------------------------------------

/**
 * GIF用LZW圧縮。可変長コード(最大12bit)を使い、
 * ストリームをサブブロック(最大255バイト)に分割して出力する。
 */
function lzwCompress(pixels: Uint8Array, minCodeSize: number): number[] {
  const clearCode = 1 << minCodeSize
  const eoiCode = clearCode + 1
  const output: number[] = []

  // ビットバッファ
  let bitBuf = 0
  let bitCount = 0
  // GIFサブブロック: 最大255バイトのチャンクに分割
  let blockBuf: number[] = []

  function flushBlock(): void {
    if (blockBuf.length > 0) {
      output.push(blockBuf.length)
      for (const b of blockBuf) output.push(b)
      blockBuf = []
    }
  }

  function writeBits(code: number, bits: number): void {
    bitBuf |= code << bitCount
    bitCount += bits
    while (bitCount >= 8) {
      blockBuf.push(bitBuf & 0xff)
      bitBuf >>= 8
      bitCount -= 8
      if (blockBuf.length >= 255) flushBlock()
    }
  }

  // 辞書の初期化
  let codeSize = minCodeSize + 1
  let nextCode = eoiCode + 1
  // テーブルを Map<string, number> で管理する。
  // キーは前置列を表す文字列。ピクセルアートは色数が少ないため高速。
  let table = new Map<string, number>()

  function initTable(): void {
    table.clear()
    for (let i = 0; i < clearCode; i++) {
      table.set(String(i), i)
    }
    nextCode = eoiCode + 1
    codeSize = minCodeSize + 1
  }

  // Clear Codeを出力して辞書を初期化
  initTable()
  writeBits(clearCode, codeSize)

  if (pixels.length === 0) {
    writeBits(eoiCode, codeSize)
    // 残りビットをフラッシュ
    if (bitCount > 0) {
      blockBuf.push(bitBuf & 0xff)
    }
    flushBlock()
    output.push(0) // ブロック終端
    return output
  }

  let current = String(pixels[0])

  for (let i = 1; i < pixels.length; i++) {
    const next = current + ',' + pixels[i]
    if (table.has(next)) {
      current = next
    } else {
      writeBits(table.get(current)!, codeSize)

      if (nextCode < 4096) {
        table.set(next, nextCode++)
        if (nextCode > (1 << codeSize) && codeSize < 12) {
          codeSize++
        }
      } else {
        // 辞書がいっぱいになったらクリアして再初期化
        writeBits(clearCode, codeSize)
        initTable()
      }

      current = String(pixels[i])
    }
  }

  // 最後のシーケンスを出力
  writeBits(table.get(current)!, codeSize)
  writeBits(eoiCode, codeSize)

  // 残りビットをフラッシュ
  if (bitCount > 0) {
    blockBuf.push(bitBuf & 0xff)
  }
  flushBlock()
  output.push(0) // ブロック終端

  return output
}

// ---------------------------------------------------------------------------
// フレームデータ → パレットインデックス配列
// ---------------------------------------------------------------------------

function indexFrame(frame: ImageData, palette: GifPalette): Uint8Array {
  const d = frame.data
  const pixels = new Uint8Array(frame.width * frame.height)

  // パレットの逆引きマップを構築 (RGB key → index)
  const lookup = new Map<number, number>()
  for (let i = 0; i < palette.colors.length; i++) {
    const [r, g, b] = palette.colors[i]
    lookup.set((r << 16) | (g << 8) | b, i)
  }

  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) {
      // 透明ピクセル
      pixels[i / 4] = palette.transparentIndex >= 0 ? palette.transparentIndex : 0
    } else {
      const key = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2]
      // パレットに無い色は最近傍色を使う(通常は発生しない)
      pixels[i / 4] = lookup.get(key) ?? 0
    }
  }

  return pixels
}

// ---------------------------------------------------------------------------
// GIF89a バイナリ組み立て
// ---------------------------------------------------------------------------

/**
 * アニメーションGIFをエンコードする。
 * @param frames 各フレームの ImageData (全て同じサイズであること)
 * @param fps フレームレート
 * @param scale NN拡大倍率 (1 = そのまま, 4 = 4倍拡大)
 * @returns GIF画像の Blob
 */
export function encodeAnimatedGif(
  frames: ImageData[],
  fps: number,
  scale: number = 1,
): Blob {
  if (frames.length === 0) throw new Error('フレームが0個です')

  // フレーム遅延 (1/100秒単位)。GIF仕様の最小は2(=20ms)
  const delay = Math.max(2, Math.round(100 / fps))
  const srcW = frames[0].width
  const srcH = frames[0].height
  const w = srcW * scale
  const h = srcH * scale

  // NN拡大が必要な場合はフレームを拡大する
  let processedFrames = frames
  if (scale > 1) {
    processedFrames = frames.map((frame) => {
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')!
      ctx.imageSmoothingEnabled = false
      // ImageDataをcanvasに描画してから拡大
      const tmpCanvas = document.createElement('canvas')
      tmpCanvas.width = srcW
      tmpCanvas.height = srcH
      tmpCanvas.getContext('2d')!.putImageData(frame, 0, 0)
      ctx.drawImage(tmpCanvas, 0, 0, w, h)
      return ctx.getImageData(0, 0, w, h)
    })
  }

  const palette = buildPalette(processedFrames)
  const buf: number[] = []

  // --- GIF89a ヘッダ ---
  // シグネチャ + バージョン
  for (const c of 'GIF89a') buf.push(c.charCodeAt(0))

  // 論理スクリーン記述子
  writeLE16(buf, w) // 幅
  writeLE16(buf, h) // 高さ
  // パックフィールド: グローバルカラーテーブルあり, 色解像度, ソートなし, テーブルサイズ
  buf.push(0x80 | ((palette.bitsPerPixel - 1) << 4) | (palette.bitsPerPixel - 1))
  buf.push(0)    // 背景色インデックス
  buf.push(0)    // ピクセルアスペクト比

  // グローバルカラーテーブル
  for (const [r, g, b] of palette.colors) {
    buf.push(r, g, b)
  }

  // --- Netscape アプリケーション拡張 (無限ループ) ---
  buf.push(0x21, 0xff) // 拡張導入子 + アプリケーションラベル
  buf.push(11)         // ブロックサイズ
  for (const c of 'NETSCAPE2.0') buf.push(c.charCodeAt(0))
  buf.push(3)          // サブブロックサイズ
  buf.push(1)          // サブブロックID
  writeLE16(buf, 0)    // ループ回数 (0 = 無限)
  buf.push(0)          // ブロック終端

  // --- 各フレーム ---
  for (const frame of processedFrames) {
    // Graphics Control Extension
    buf.push(0x21, 0xf9) // 拡張導入子 + グラフィック制御ラベル
    buf.push(4)          // ブロックサイズ
    // パックフィールド: disposal=1(前の画像を残さない), 透明色フラグ
    const hasTransparency = palette.transparentIndex >= 0
    buf.push(
      (2 << 2) | // disposal method: 背景色に復元 (前フレームをクリアして残像を防ぐ)
      (hasTransparency ? 1 : 0), // 透明色フラグ
    )
    writeLE16(buf, delay) // フレーム遅延
    buf.push(hasTransparency ? palette.transparentIndex : 0) // 透明色インデックス
    buf.push(0)           // ブロック終端

    // Image Descriptor
    buf.push(0x2c) // イメージセパレータ
    writeLE16(buf, 0) // left
    writeLE16(buf, 0) // top
    writeLE16(buf, w) // width
    writeLE16(buf, h) // height
    buf.push(0)       // パックフィールド: ローカルカラーテーブルなし

    // LZW圧縮データ
    const pixels = indexFrame(frame, palette)
    const minCodeSize = Math.max(2, palette.bitsPerPixel)
    buf.push(minCodeSize) // LZW最小コードサイズ
    const compressed = lzwCompress(pixels, minCodeSize)
    for (const b of compressed) buf.push(b)
  }

  // --- GIF トレーラ ---
  buf.push(0x3b)

  return new Blob([new Uint8Array(buf)], { type: 'image/gif' })
}

// ---------------------------------------------------------------------------
// 公開API: dataURL配列 → GIFダウンロード
// ---------------------------------------------------------------------------

/**
 * アニメーションフレーム(dataURL配列)からGIFを生成してダウンロードする。
 * @param smallFrames ネイティブ解像度の dataURL 配列
 * @param fps フレームレート
 * @param filename ダウンロードファイル名
 * @param scale NN拡大倍率 (デフォルト: 4)
 */
export async function downloadGif(
  smallFrames: string[],
  fps: number,
  filename: string,
  scale: number = 4,
): Promise<void> {
  // dataURL → ImageData に変換
  const imageDataList: ImageData[] = []
  for (const dataUrl of smallFrames) {
    const img = await loadImage(dataUrl)
    const canvas = document.createElement('canvas')
    canvas.width = img.width
    canvas.height = img.height
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(img, 0, 0)
    imageDataList.push(ctx.getImageData(0, 0, img.width, img.height))
  }

  const blob = encodeAnimatedGif(imageDataList, fps, scale)

  // Blob URL でダウンロード
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  // メモリリーク防止のためURLを解放
  URL.revokeObjectURL(url)
}
