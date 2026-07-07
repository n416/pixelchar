// SD出力(512px)をドット絵化するユーティリティ。
// 縮小 → メディアンカット減色 → 背景透過 → 最近傍拡大 の4段階。

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

type RGB = [number, number, number]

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

  // 2. 減色 (paletteSize=0 はスキップ)
  if (paletteSize > 0) {
    const imageData = sctx.getImageData(0, 0, gridSize, gridSize)
    const d = imageData.data
    const pixels: RGB[] = []
    for (let i = 0; i < d.length; i += 4) pixels.push([d[i], d[i + 1], d[i + 2]])
    const palette = medianCut(pixels, paletteSize)
    for (let i = 0; i < d.length; i += 4) {
      const [r, g, b] = nearestColor(palette, d[i], d[i + 1], d[i + 2])
      d[i] = r
      d[i + 1] = g
      d[i + 2] = b
    }
    sctx.putImageData(imageData, 0, 0)
  }

  // 3. 背景透過 (左上ピクセルの色を背景色とみなす)
  const finalImageData = sctx.getImageData(0, 0, gridSize, gridSize)
  const fd = finalImageData.data
  const bgR = fd[0]
  const bgG = fd[1]
  const bgB = fd[2]
  const tolerance = 15
  for (let i = 0; i < fd.length; i += 4) {
    if (
      Math.abs(fd[i] - bgR) <= tolerance &&
      Math.abs(fd[i + 1] - bgG) <= tolerance &&
      Math.abs(fd[i + 2] - bgB) <= tolerance
    ) {
      fd[i + 3] = 0
    }
  }
  sctx.putImageData(finalImageData, 0, 0)

  // 4. 最近傍で表示用に拡大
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
