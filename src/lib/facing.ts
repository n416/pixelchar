// 生成コマの左右向き判定。
//
// SD1.5 + ControlNet OpenPose は左右の向き指示が弱く、まれにコマ全体が
// 鏡像(左右反転)で生成される。これを機械的に検出するため、生成済みコマを
// WebUIのOpenPose検出器 (/controlnet/detect) で逆解析し、検出された顔
// キーポイント(鼻・目)が全関節の重心に対して左右どちらに寄っているかを見る。
// 顔が検出できたコマでは判定が全問正解、検出不能コマは棄権できることを
// 実機検証済み (2026-07)。画素比較(SSD)方式は判別力が無く廃止済み。
//
// 'unknown' は判定を棄権する(誤検出で正常コマを壊すのを防ぐため)。
// 棄権したコマはユーザーが手動の🔄リロールで直せる。

export type Facing = 'right' | 'left' | 'unknown'

interface DetectResponse {
  images?: string[]
}

function stripDataUrl(dataUrl: string): string {
  return dataUrl.replace(/^data:image\/\w+;base64,/, '')
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('画像の読み込みに失敗しました'))
    img.src = dataUrl
  })
}

// 顔キーポイントの色 (OpenPose標準。skeleton.ts の KP_COLORS と同一の配色)
// nose(赤) / Reye(紫) / Leye(マゼンタ)
const FACE_COLORS: [number, number, number][] = [
  [255, 0, 0], // 0 nose
  [170, 0, 255], // 14 Reye
  [255, 0, 255], // 15 Leye
]
const FACE_COLOR_TOLERANCE = 35
const MIN_FACE_PIXELS = 10
const CENTER_THRESHOLD = 15 // px。顔xと重心xの差がこれ未満なら判定を棄権する

function isFaceColor(r: number, g: number, b: number): boolean {
  return FACE_COLORS.some(
    ([fr, fg, fb]) =>
      Math.abs(r - fr) <= FACE_COLOR_TOLERANCE &&
      Math.abs(g - fg) <= FACE_COLOR_TOLERANCE &&
      Math.abs(b - fb) <= FACE_COLOR_TOLERANCE,
  )
}

/**
 * 生成コマをWebUIのOpenPose検出器で逆解析し、顔キーポイント位置から向きを判定する。
 * fetch失敗・レスポンス不正・顔キーポイントが少なすぎる場合は 'unknown' を返す。
 */
export async function detectFacing(frameDataUrl: string): Promise<Facing> {
  let json: DetectResponse
  try {
    const r = await fetch('/controlnet/detect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        controlnet_module: 'openpose',
        controlnet_input_images: [stripDataUrl(frameDataUrl)],
        controlnet_processor_res: 512,
      }),
    })
    if (!r.ok) return 'unknown'
    json = await r.json()
  } catch {
    return 'unknown'
  }
  if (!json.images || json.images.length === 0) return 'unknown'

  let img: HTMLImageElement
  try {
    img = await loadImage(`data:image/png;base64,${json.images[0]}`)
  } catch {
    return 'unknown'
  }

  const canvas = document.createElement('canvas')
  canvas.width = img.width
  canvas.height = img.height
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(img, 0, 0)
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height)

  // 全関節ドット(明るい画素)の重心xと、顔キーポイントのみの平均xを求める
  let bodySumX = 0
  let bodyCount = 0
  let faceSumX = 0
  let faceCount = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const r = data[i]
      const g = data[i + 1]
      const b = data[i + 2]
      if (r + g + b < 200 || Math.max(r, g, b) <= 220) continue
      bodySumX += x
      bodyCount++
      if (isFaceColor(r, g, b)) {
        faceSumX += x
        faceCount++
      }
    }
  }

  if (faceCount < MIN_FACE_PIXELS || bodyCount === 0) return 'unknown'
  const bodyX = bodySumX / bodyCount
  const faceX = faceSumX / faceCount
  const diff = faceX - bodyX
  if (diff >= CENTER_THRESHOLD) return 'right'
  if (diff <= -CENTER_THRESHOLD) return 'left'
  return 'unknown'
}
