// AUTOMATIC1111 WebUI API クライアント (vite の proxy 経由で 127.0.0.1:7860 へ)
const BASE = '/sdapi/v1'

export const NEGATIVE_PROMPT =
  'blurry, realistic, photograph, 3d render, text, watermark, signature, deformed, extra limbs, bad anatomy, bad proportions, messy background, jpeg artifacts, low quality, noisy'

export interface SdStatus {
  connected: boolean
  model: string
}

export async function getStatus(): Promise<SdStatus> {
  try {
    const r = await fetch(`${BASE}/options`)
    if (!r.ok) return { connected: false, model: '' }
    const opts = await r.json()
    return { connected: true, model: String(opts.sd_model_checkpoint ?? '') }
  } catch {
    return { connected: false, model: '' }
  }
}

export interface SdModel {
  title: string // 例: "DreamShaper_8_pruned.safetensors [879db523c3]"
  model_name: string
}

export async function getModels(): Promise<SdModel[]> {
  const r = await fetch(`${BASE}/sd-models`)
  if (!r.ok) throw new Error(`sd-models failed: ${r.status}`)
  return r.json()
}

/** モデル切替。ロード完了までブロックするので数十秒かかることがある */
export async function setModel(title: string): Promise<void> {
  const r = await fetch(`${BASE}/options`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sd_model_checkpoint: title }),
  })
  if (!r.ok) throw new Error(`モデル切替に失敗しました: ${r.status} ${await r.text()}`)
}

export interface GenerateResult {
  images: string[] // base64 (ヘッダなし)
  seeds: number[]
}

interface A1111Response {
  images: string[]
  info: string
}

function parseSeeds(info: string, count: number): number[] {
  try {
    const parsed = JSON.parse(info)
    if (Array.isArray(parsed.all_seeds)) return parsed.all_seeds
    if (typeof parsed.seed === 'number') return Array(count).fill(parsed.seed)
  } catch {
    /* info が無くても致命的ではない */
  }
  return Array(count).fill(-1)
}

export async function txt2img(params: {
  prompt: string
  steps: number
  cfgScale: number
  seed: number
  batchSize: number
}): Promise<GenerateResult> {
  const r = await fetch(`${BASE}/txt2img`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt: params.prompt,
      negative_prompt: NEGATIVE_PROMPT,
      steps: params.steps,
      cfg_scale: params.cfgScale,
      width: 512,
      height: 512,
      seed: params.seed,
      batch_size: params.batchSize,
      sampler_name: 'Euler a',
    }),
  })
  if (!r.ok) throw new Error(`txt2img failed: ${r.status} ${await r.text()}`)
  const data: A1111Response = await r.json()
  return { images: data.images, seeds: parseSeeds(data.info, data.images.length) }
}

// ControlNet プリプロセッサ名。モデル正式名(ハッシュ付き)は起動時に model_list から解決する。
export const IP_ADAPTER_MODULE = 'ip-adapter_clip_sd15'

function stripDataUrl(dataUrl: string): string {
  return dataUrl.replace(/^data:image\/\w+;base64,/, '')
}

/**
 * ポーズ駆動の単一フレーム生成。
 * ControlNet OpenPose(骨格を直接指定) + IP-Adapter(キャラの見た目を注入)を併用し、
 * 「ポーズは必ず変わるが同一性は保たれる」1枚を生成する。
 */
export async function poseFrame(params: {
  prompt: string
  seed: number
  steps: number
  cfgScale: number
  skeletonDataUrl: string // OpenPose骨格 (前処理済みなので module は none)
  characterDataUrl: string // IP-Adapter に渡す参照キャラ
  openposeWeight: number
  ipAdapterWeight: number
  openposeModel: string
  ipAdapterModel: string
}): Promise<GenerateResult> {
  const r = await fetch(`${BASE}/txt2img`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt: params.prompt,
      negative_prompt: NEGATIVE_PROMPT,
      steps: params.steps,
      cfg_scale: params.cfgScale,
      width: 512,
      height: 512,
      seed: params.seed,
      batch_size: 1,
      sampler_name: 'Euler a',
      alwayson_scripts: {
        controlnet: {
          args: [
            {
              enabled: true,
              image: stripDataUrl(params.skeletonDataUrl),
              module: 'none', // 骨格は生成済みなので前処理不要
              model: params.openposeModel,
              weight: params.openposeWeight,
              resize_mode: 'Just Resize',
              control_mode: 'Balanced',
              pixel_perfect: true,
            },
            {
              enabled: true,
              image: stripDataUrl(params.characterDataUrl),
              module: IP_ADAPTER_MODULE,
              model: params.ipAdapterModel,
              weight: params.ipAdapterWeight,
              resize_mode: 'Crop and Resize',
              control_mode: 'Balanced',
              pixel_perfect: true,
            },
          ],
        },
      },
    }),
  })
  if (!r.ok) throw new Error(`poseFrame failed: ${r.status} ${await r.text()}`)
  const data: A1111Response = await r.json()
  return { images: data.images, seeds: parseSeeds(data.info, data.images.length) }
}

/**
 * IP-Adapter単体で方向別参照画像を生成する。
 * 元キャラの見た目をIP-Adapterで注入しつつ、プロンプトで向きだけ変える。
 * OpenPoseは使わない（ポーズ指定不要、立ち姿のまま向きを変えたいだけ）。
 */
export async function directionView(params: {
  prompt: string
  seed: number
  steps: number
  cfgScale: number
  characterDataUrl: string // 元キャラ画像をIP-Adapterの参照に使う
  ipAdapterWeight: number
  ipAdapterModel: string
}): Promise<GenerateResult> {
  const r = await fetch(`${BASE}/txt2img`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt: params.prompt,
      negative_prompt: NEGATIVE_PROMPT,
      steps: params.steps,
      cfg_scale: params.cfgScale,
      width: 512,
      height: 512,
      seed: params.seed,
      batch_size: 1,
      sampler_name: 'Euler a',
      alwayson_scripts: {
        controlnet: {
          args: [
            {
              enabled: true,
              image: stripDataUrl(params.characterDataUrl),
              module: IP_ADAPTER_MODULE,
              model: params.ipAdapterModel,
              weight: params.ipAdapterWeight,
              resize_mode: 'Crop and Resize',
              control_mode: 'Balanced',
              pixel_perfect: true,
            },
          ],
        },
      },
    }),
  })
  if (!r.ok) throw new Error(`directionView failed: ${r.status} ${await r.text()}`)
  const data: A1111Response = await r.json()
  return { images: data.images, seeds: parseSeeds(data.info, data.images.length) }
}

export interface CnModel {
  model_name: string
  title?: string
}

/** ControlNet が認識しているモデル一覧 (title付き識別子) を返す */
export async function getControlNetModels(): Promise<string[]> {
  const r = await fetch(`/controlnet/model_list`)
  if (!r.ok) throw new Error(`controlnet model_list failed: ${r.status}`)
  const data = await r.json()
  return Array.isArray(data.model_list) ? data.model_list : []
}

/** 現在実行中ジョブの進捗 (0〜1)。ジョブが無ければ 0。 */
export async function getProgress(): Promise<number> {
  try {
    const r = await fetch(`${BASE}/progress?skip_current_image=true`)
    if (!r.ok) return 0
    const data = await r.json()
    return typeof data.progress === 'number' ? data.progress : 0
  } catch {
    return 0
  }
}
