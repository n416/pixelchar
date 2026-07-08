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
  smallFull: string // 背景・影を透過する前の完全版 (gridSize x gridSize、減色のみ適用)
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

  // 2a. 背景マスク: フラッドフィル方式 (左上ピクセルの色を基準色とみなす)。
  //     パレットロック時は背景色(白)がパレットに無くキャラ色に化けるため、
  //     減色「前」の色で背景を判定しておく必要がある。
  //     画像4辺の境界ピクセルのうち基準色±toleranceのものだけをシードにBFSで
  //     塗り広げる。SD出力の背景は無地なので外周から連結している領域のみが
  //     対象になり、旧来の「全体一致」判定で起きていたキャラ内部の白
  //     (目のハイライト等)の誤透明化が解消される。
  const bgR = d[0]
  const bgG = d[1]
  const bgB = d[2]
  const tolerance = 15
  const numPixels = gridSize * gridSize
  const isBg = new Uint8Array(numPixels)
  const visited = new Uint8Array(numPixels)
  const matchesBg = (p: number) =>
    Math.abs(d[p * 4] - bgR) <= tolerance &&
    Math.abs(d[p * 4 + 1] - bgG) <= tolerance &&
    Math.abs(d[p * 4 + 2] - bgB) <= tolerance

  const bgStack: number[] = []
  const trySeedBg = (p: number) => {
    if (!visited[p] && matchesBg(p)) {
      visited[p] = 1
      bgStack.push(p)
    }
  }
  for (let x = 0; x < gridSize; x++) {
    trySeedBg(x) // 上辺
    trySeedBg((gridSize - 1) * gridSize + x) // 下辺
  }
  for (let y = 0; y < gridSize; y++) {
    trySeedBg(y * gridSize) // 左辺
    trySeedBg(y * gridSize + gridSize - 1) // 右辺
  }
  while (bgStack.length > 0) {
    const p = bgStack.pop()!
    isBg[p] = 1
    const x = p % gridSize
    const y = (p / gridSize) | 0
    if (x > 0) trySeedBg(p - 1)
    if (x < gridSize - 1) trySeedBg(p + 1)
    if (y > 0) trySeedBg(p - gridSize)
    if (y < gridSize - 1) trySeedBg(p + gridSize)
  }

  // 2a'. 閉じた背景ポケットの除去。
  //      脚の間や腕の下など、影やキャラに囲まれて外周と繋がらない背景色の領域は
  //      フラッドフィルでは拾えない。背景色に一致するのに isBg でないピクセルの
  //      連結成分を求め、一定サイズ以上のものだけ背景として透明化する。
  //      小さな成分(目のハイライト等の白)は意図的に保持する。
  const pocketMinArea = Math.max(4, Math.round(numPixels / 500)) // 64x64で約8px
  const pocketVisited = new Uint8Array(numPixels)
  for (let p0 = 0; p0 < numPixels; p0++) {
    if (isBg[p0] || pocketVisited[p0] || !matchesBg(p0)) continue
    const pocket: number[] = []
    const stack = [p0]
    pocketVisited[p0] = 1
    while (stack.length > 0) {
      const p = stack.pop()!
      pocket.push(p)
      const x = p % gridSize
      const y = (p / gridSize) | 0
      const tryAdd = (r: number) => {
        if (!isBg[r] && !pocketVisited[r] && matchesBg(r)) {
          pocketVisited[r] = 1
          stack.push(r)
        }
      }
      if (x > 0) tryAdd(p - 1)
      if (x < gridSize - 1) tryAdd(p + 1)
      if (y > 0) tryAdd(p - gridSize)
      if (y < gridSize - 1) tryAdd(p + gridSize)
    }
    if (pocket.length >= pocketMinArea) {
      for (const p of pocket) isBg[p] = 1
    }
  }

  // 2b. 接地影の自動削除。
  //     isBg でない不透明ピクセルの連結成分(4近傍)を求め、最大の成分をキャラ本体
  //     として保持する。それ以外の成分は「接地している(全体の下端から30%の範囲に
  //     上端がある)」かつ「平たい(幅が高さの2倍以上)」の両方を満たす場合のみ
  //     影とみなして透明化する。杖の先端のようなキャラから離れた小さな部品は
  //     どちらか片方の条件しか満たさない(接地していない、または平たくない)ため
  //     誤って消えることはない。
  const labels = new Int32Array(numPixels).fill(-1)
  interface Component {
    indices: number[]
    minX: number
    maxX: number
    minY: number
    maxY: number
  }
  const components: Component[] = []
  let overallMinY = Infinity
  let overallMaxY = -Infinity

  for (let p = 0; p < numPixels; p++) {
    if (isBg[p] || labels[p] !== -1) continue
    const compIndex = components.length
    const indices: number[] = []
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    const compStack = [p]
    labels[p] = compIndex
    while (compStack.length > 0) {
      const q = compStack.pop()!
      indices.push(q)
      const x = q % gridSize
      const y = (q / gridSize) | 0
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      const tryAddToComp = (r: number) => {
        if (!isBg[r] && labels[r] === -1) {
          labels[r] = compIndex
          compStack.push(r)
        }
      }
      if (x > 0) tryAddToComp(q - 1)
      if (x < gridSize - 1) tryAddToComp(q + 1)
      if (y > 0) tryAddToComp(q - gridSize)
      if (y < gridSize - 1) tryAddToComp(q + gridSize)
    }
    if (minY < overallMinY) overallMinY = minY
    if (maxY > overallMaxY) overallMaxY = maxY
    components.push({ indices, minX, maxX, minY, maxY })
  }

  if (components.length > 1) {
    // 最大の成分(ピクセル数最大)をキャラ本体とする
    let largest = 0
    for (let i = 1; i < components.length; i++) {
      if (components[i].indices.length > components[largest].indices.length) largest = i
    }
    const overallHeight = overallMaxY - overallMinY + 1
    const groundThresholdY = overallMaxY - overallHeight * 0.3
    components.forEach((comp, i) => {
      if (i === largest) return
      const width = comp.maxX - comp.minX + 1
      const height = comp.maxY - comp.minY + 1
      const isGrounded = comp.minY >= groundThresholdY
      const isFlat = width >= height * 2
      if (isGrounded && isFlat) {
        for (const idx of comp.indices) isBg[idx] = 1
      }
    })
  }

  // 3. 減色。fixedPalette 指定時はそのパレットへ強制マッピング（パレットロック）。
  //    低解像度スプライトの同一性の大半は配色なので、元キャラのパレットを
  //    方向ビューやアクションフレームに強制すると「別人感」が大きく減る。
  //    未指定時は従来どおり medianCut で減色 (paletteSize=0 はスキップ)。
  //    復元編集(SpriteEditor)用に smallFull を後段で作るため、isBg のピクセルも
  //    スキップせず全ピクセルを減色しておく(alpha0にするのは次のステップ)。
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
      const [r, g, b] = nearestColor(palette, d[i], d[i + 1], d[i + 2])
      d[i] = r
      d[i + 1] = g
      d[i + 2] = b
    }
  }

  // 3b. 完全版(smallFull)を確定させる。背景・影の透過を一切行わない状態を
  //     ここで保存しておくことで、後からドット単位の「復元」編集ができる。
  const fullCanvas = document.createElement('canvas')
  fullCanvas.width = gridSize
  fullCanvas.height = gridSize
  const fctx = fullCanvas.getContext('2d')!
  fctx.putImageData(imageData, 0, 0)
  const smallFull = fullCanvas.toDataURL('image/png')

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
    smallFull,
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

/** 画像dataURLを水平反転して返す (サイズ・形式は維持)。反転コマの手動修正に使う */
export async function mirrorDataUrl(dataUrl: string): Promise<string> {
  const img = await loadImage(dataUrl)
  const canvas = document.createElement('canvas')
  canvas.width = img.width
  canvas.height = img.height
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingEnabled = false
  ctx.translate(img.width, 0)
  ctx.scale(-1, 1)
  ctx.drawImage(img, 0, 0)
  return canvas.toDataURL('image/png')
}

export function downloadDataUrl(dataUrl: string, filename: string) {
  const a = document.createElement('a')
  a.href = dataUrl
  a.download = filename
  a.click()
}
