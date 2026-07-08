// SD出力(512px)をドット絵化するユーティリティ。
// 縮小 → 背景マスク → 減色(メディアンカット or 固定パレット) → 背景透過 → 最近傍拡大。

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

export type RGB = [number, number, number]

/** メディアンカット法で代表色 paletteSize 色を求める */
function medianCut(pixels: RGB[], paletteSize: number): RGB[] {
  type Bucket = RGB[]
  let buckets: Bucket[] = [pixels]
  while (buckets.length < paletteSize) {
    // 最も色の広がりが大きいバケツを分割する
    let widest = -1
    let widestRange = -1
    let widestChannel = 0
    buckets.forEach((bucket, i) => {
      if (bucket.length < 2) return
      for (let c = 0; c < 3; c++) {
        let min = 255
        let max = 0
        for (const p of bucket) {
          if (p[c] < min) min = p[c]
          if (p[c] > max) max = p[c]
        }
        if (max - min > widestRange) {
          widestRange = max - min
          widest = i
          widestChannel = c
        }
      }
    })
    if (widest === -1) break
    const bucket = buckets[widest]
    bucket.sort((a, b) => a[widestChannel] - b[widestChannel])
    const mid = Math.floor(bucket.length / 2)
    buckets.splice(widest, 1, bucket.slice(0, mid), bucket.slice(mid))
  }
  return buckets
    .filter((b) => b.length > 0)
    .map((b) => {
      const sum = b.reduce((acc, p) => [acc[0] + p[0], acc[1] + p[1], acc[2] + p[2]] as RGB, [0, 0, 0] as RGB)
      return [
        Math.round(sum[0] / b.length),
        Math.round(sum[1] / b.length),
        Math.round(sum[2] / b.length),
      ] as RGB
    })
}

function nearestColor(palette: RGB[], r: number, g: number, b: number): RGB {
  let best = palette[0]
  let bestDist = Infinity
  for (const p of palette) {
    const d = (p[0] - r) ** 2 + (p[1] - g) ** 2 + (p[2] - b) ** 2
    if (d < bestDist) {
      bestDist = d
      best = p
    }
  }
  return best
}

export interface PixelatedImage {
  small: string // gridSize x gridSize のPNG dataURL
  display: string // 512pxに最近傍拡大した表示用dataURL
}

export async function pixelate(
  srcDataUrl: string,
  gridSize: number,
  paletteSize: number,
  fixedPalette?: RGB[],
): Promise<PixelatedImage> {
  const img = await loadImage(srcDataUrl)

  // 1. 縮小
  const smallCanvas = document.createElement('canvas')
  smallCanvas.width = gridSize
  smallCanvas.height = gridSize
  const sctx = smallCanvas.getContext('2d')!
  // スムージングをオフにすることで、SDが出力したドット感（エッジ）をある程度残したまま縮小する
  sctx.imageSmoothingEnabled = false
  sctx.drawImage(img, 0, 0, gridSize, gridSize)

  const imageData = sctx.getImageData(0, 0, gridSize, gridSize)
  const d = imageData.data

  // 2. 背景マスク (左上ピクセルの色を背景色とみなす)。
  //    パレットロック時は背景色(白)がパレットに無くキャラ色に化けるため、
  //    減色「前」の色で背景を判定しておく必要がある。
  const bgR = d[0]
  const bgG = d[1]
  const bgB = d[2]
  const tolerance = 15
  const isBg = new Uint8Array(gridSize * gridSize)
  for (let i = 0; i < d.length; i += 4) {
    if (
      Math.abs(d[i] - bgR) <= tolerance &&
      Math.abs(d[i + 1] - bgG) <= tolerance &&
      Math.abs(d[i + 2] - bgB) <= tolerance
    ) {
      isBg[i / 4] = 1
    }
  }

  // 3. 減色。fixedPalette 指定時はそのパレットへ強制マッピング（パレットロック）。
  //    低解像度スプライトの同一性の大半は配色なので、元キャラのパレットを
  //    方向ビューやアクションフレームに強制すると「別人感」が大きく減る。
  //    未指定時は従来どおり medianCut で減色 (paletteSize=0 はスキップ)。
  const useFixed = fixedPalette !== undefined && fixedPalette.length > 0
  if (useFixed || paletteSize > 0) {
    let palette: RGB[]
    if (useFixed) {
      palette = fixedPalette
    } else {
      const pixels: RGB[] = []
      for (let i = 0; i < d.length; i += 4) pixels.push([d[i], d[i + 1], d[i + 2]])
      palette = medianCut(pixels, paletteSize)
    }
    for (let i = 0; i < d.length; i += 4) {
      if (isBg[i / 4]) continue // 背景は透過されるので減色不要
      const [r, g, b] = nearestColor(palette, d[i], d[i + 1], d[i + 2])
      d[i] = r
      d[i + 1] = g
      d[i + 2] = b
    }
  }

  // 4. 背景透過
  for (let i = 0; i < d.length; i += 4) {
    if (isBg[i / 4]) d[i + 3] = 0
  }
  sctx.putImageData(imageData, 0, 0)

  // 5. 最近傍で表示用に拡大
  const displayCanvas = document.createElement('canvas')
  displayCanvas.width = 512
  displayCanvas.height = 512
  const dctx = displayCanvas.getContext('2d')!
  dctx.imageSmoothingEnabled = false
  dctx.drawImage(smallCanvas, 0, 0, 512, 512)

  return {
    small: smallCanvas.toDataURL('image/png'),
    display: displayCanvas.toDataURL('image/png'),
  }
}

/**
 * ピクセル化済み画像(small)から不透明ピクセルの使用色を抽出する。
 * pixelate の fixedPalette に渡すことで、別の画像を同じ配色に固定できる。
 */
export async function extractPalette(smallDataUrl: string): Promise<RGB[]> {
  const img = await loadImage(smallDataUrl)
  const canvas = document.createElement('canvas')
  canvas.width = img.width
  canvas.height = img.height
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(img, 0, 0)
  const d = ctx.getImageData(0, 0, img.width, img.height).data
  const seen = new Set<number>()
  const palette: RGB[] = []
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) continue // 透明=背景は除外
    const key = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2]
    if (seen.has(key)) continue
    seen.add(key)
    palette.push([d[i], d[i + 1], d[i + 2]])
  }
  return palette
}

/** フレームを横に並べたスプライトシートPNGを作る (ネイティブ解像度) */
export async function makeSpriteSheet(smallFrames: string[]): Promise<string> {
  const images = await Promise.all(smallFrames.map(loadImage))
  const w = images[0].width
  const h = images[0].height
  const canvas = document.createElement('canvas')
  canvas.width = w * images.length
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingEnabled = false
  images.forEach((img, i) => ctx.drawImage(img, i * w, 0))
  return canvas.toDataURL('image/png')
}

export function downloadDataUrl(dataUrl: string, filename: string) {
  const a = document.createElement('a')
  a.href = dataUrl
  a.download = filename
  a.click()
}
